///|
/// Federated unified search (Contract §1.5) for Inspect:
/// Searches inspection points, abnormal maintenance tickets, inspection records,
/// and checklist templates with relevance + recency ranking and cursor pagination.

///|
priv struct UnifiedSearchCandidate {
  id : String
  title : String
  desc : String
  activity : String
  tags : Array[(String, String)]
  open_query : Map[String, Json]
  score : Int32
}

///|
fn parse_non_neg_int(raw : String, default_val : Int) -> Int {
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
fn clean_plain_text(raw : String, max_chars : Int) -> String {
  let buf = StringBuilder()
  let mut count = 0
  let mut prev_space = true
  let mut truncated = false
  for ch in raw {
    let is_ws = ch == ' ' || ch == '\n' || ch == '\r' || ch == '\t'
    if is_ws {
      if !prev_space && count > 0 {
        if count >= max_chars {
          truncated = true
          break
        }
        buf.write_char(' ')
        count += 1
        prev_space = true
      }
    } else {
      if count >= max_chars {
        truncated = true
        break
      }
      buf.write_char(ch)
      count += 1
      prev_space = false
    }
  }
  let out = buf.to_string().trim().to_owned()
  if truncated {
    out + "…"
  } else {
    out
  }
}

///|
fn split_search_tokens(raw_term : String) -> Array[String] {
  let lower = raw_term.trim().to_owned().to_lower()
  if lower == "" {
    return []
  }
  let tokens : Array[String] = []
  for part in lower.split(" ") {
    let tok = part.to_owned().trim().to_owned()
    if tok != "" && !tokens.contains(tok) {
      tokens.push(tok)
    }
  }
  tokens
}

///|
/// Compute relevance score if all tokens appear across the combined searchable fields.
/// Returns `0` when not matched.
fn score_match(
  tokens : Array[String],
  full_term : String,
  primary : String,
  secondary : String,
  tertiary : String,
  base_boost : Int32,
) -> Int32 {
  if tokens.is_empty() {
    return 0
  }
  let p = primary.to_lower()
  let s = secondary.to_lower()
  let t = tertiary.to_lower()
  let all = "\{p} \{s} \{t}"

  for tok in tokens {
    if !all.contains(tok) {
      return 0
    }
  }

  let mut score = base_boost
  if p == full_term {
    score += 120
  } else if p.has_prefix(full_term) {
    score += 90
  } else if p.contains(full_term) {
    score += 65
  } else if s.contains(full_term) {
    score += 35
  } else if t.contains(full_term) {
    score += 18
  }

  for tok in tokens {
    if p.contains(tok) {
      score += 20
    } else if s.contains(tok) {
      score += 10
    } else {
      score += 5
    }
  }
  score
}

///|
fn join_non_empty(parts : Array[String], sep : String) -> String {
  let filtered : Array[String] = []
  for p in parts {
    let t = p.trim().to_owned()
    if t != "" {
      filtered.push(t)
    }
  }
  filtered.join(sep)
}

///|
fn frequency_tag(freq : String, is_en : Bool) -> (String, String) {
  match freq {
    "weekly" => (if is_en { "Weekly" } else { "周检" }, "muted")
    "monthly" => (if is_en { "Monthly" } else { "月检" }, "muted")
    _ => (if is_en { "Daily" } else { "日检" }, "muted")
  }
}

///|
fn point_status_tag(p : InspectionPoint, is_en : Bool) -> (String, String) {
  if !p.active {
    (if is_en { "Inactive" } else { "已停用" }, "muted")
  } else if p.is_overdue {
    (if is_en { "Overdue" } else { "已漏检" }, "danger")
  } else if p.last_status == "abnormal" || p.open_ticket_count > 0 {
    (if is_en { "Abnormal" } else { "异常" }, "danger")
  } else if p.last_status == "normal" {
    (if is_en { "Normal" } else { "正常" }, "success")
  } else {
    (if is_en { "Unchecked" } else { "待首检" }, "muted")
  }
}

///|
fn ticket_status_tag(status : String, is_en : Bool) -> (String, String) {
  match status {
    "pending" => (if is_en { "Pending" } else { "待处理" }, "danger")
    "in_progress" => (if is_en { "In Progress" } else { "整改中" }, "warning")
    "pending_review" =>
      (if is_en { "Pending Review" } else { "待复检" }, "info")
    "closed" => (if is_en { "Closed" } else { "已销项" }, "success")
    _ => (status, "muted")
  }
}

///|
fn ticket_severity_tag(severity : String, is_en : Bool) -> (String, String) {
  match severity {
    "high" => (if is_en { "High" } else { "高危" }, "danger")
    "medium" => (if is_en { "Medium" } else { "中危" }, "warning")
    _ => (if is_en { "Low" } else { "低危" }, "muted")
  }
}

///|
fn UnifiedSearchCandidate::to_json(self : UnifiedSearchCandidate) -> Json {
  let tag_arr : Array[Json] = []
  let max_tags = if self.tags.length() > 3 { 3 } else { self.tags.length() }
  for i = 0; i < max_tags; i = i + 1 {
    let (name, tone) = self.tags[i]
    let tm : Map[String, Json] = Map([])
    tm["name"] = Json::string(name)
    tm["tone"] = Json::string(tone)
    tag_arr.push(Json::object(tm))
  }

  let open_obj : Map[String, Json] = Map([])
  open_obj["key"] = Json::string("home")
  open_obj["query"] = Json::object(self.open_query)

  let entry : Map[String, Json] = Map([])
  entry["id"] = Json::string(self.id)
  entry["title"] = Json::string(self.title)
  entry["desc"] = Json::string(self.desc)
  entry["activity"] = Json::string(self.activity)
  entry["icon"] = Json::string("")
  entry["tags"] = Json::array(tag_arr)
  entry["open"] = Json::object(open_obj)
  Json::object(entry)
}

///|
/// Execute federated unified search across points, abnormal tickets, records, and templates.
/// NOTE: Strictly excludes sensitive fields (`verify_code`, `scan_token`) from search & output.
pub fn Store::unified_search(
  self : Store,
  raw_term : String,
  limit : Int,
  offset : Int,
  is_en : Bool,
) -> (Array[Json], Bool, String?) raise @plugin_kit.ApiFail {
  let trimmed = raw_term.trim().to_owned()
  if trimmed == "" {
    return ([], false, None)
  }
  let full_term = trimmed.to_lower()
  let tokens = split_search_tokens(trimmed)
  if tokens.is_empty() {
    return ([], false, None)
  }

  let candidates : Array[UnifiedSearchCandidate] = []

  // 1. Abnormal / maintenance tickets
  let tickets = self.list_tickets()
  for tk in tickets {
    let primary = "\{tk.ticket_no} \{tk.point_name} \{tk.point_code}"
    let secondary = "\{tk.summary} \{tk.point_area} \{tk.rectify_note} \{tk.review_note}"
    let tertiary = "\{tk.assignee_name} \{tk.reporter_name} \{tk.rectified_by_name} \{tk.reviewed_by_name}"
    let boost : Int32 = if tk.status != "closed" { 20 } else { 8 }
    let score = score_match(
      tokens,
      full_term,
      primary,
      secondary,
      tertiary,
      boost,
    )
    if score > 0 {
      let title = if tk.point_name != "" {
        "\{tk.ticket_no} · \{tk.point_name}"
      } else {
        tk.ticket_no
      }
      let desc_raw = join_non_empty(
        [
          tk.summary,
          tk.point_area,
          if tk.rectify_note != "" { tk.rectify_note } else { "" },
        ],
        " · ",
      )
      let tags : Array[(String, String)] = [
        (if is_en { "Ticket" } else { "异常工单" }, "info"),
        ticket_status_tag(tk.status, is_en),
        ticket_severity_tag(tk.severity, is_en),
      ]
      let q : Map[String, Json] = Map([])
      q["tab"] = Json::string("tickets")
      q["ticketId"] = Json::string(tk.id)
      candidates.push({
        id: "ticket:\{tk.id}",
        title,
        desc: clean_plain_text(desc_raw, 140),
        activity: tk.updated_at,
        tags,
        open_query: q,
        score,
      })
    }
  }

  // 2. Inspection points / equipment (never index verify_code or scan_token!)
  let points = self.list_points()
  for p in points {
    let primary = "\{p.name} \{p.code}"
    let secondary = "\{p.area} \{p.location} \{p.category} \{p.template_name}"
    let tertiary = "\{p.owner_name} \{p.last_inspector_name}"
    let boost : Int32 = if p.active { 16 } else { 4 }
    let score = score_match(
      tokens,
      full_term,
      primary,
      secondary,
      tertiary,
      boost,
    )
    if score > 0 {
      let title = if p.code != "" {
        "\{p.name} (\{p.code})"
      } else {
        p.name
      }
      let owner_part = if p.owner_name != "" {
        if is_en { "Owner: \{p.owner_name}" } else { "负责人：\{p.owner_name}" }
      } else {
        ""
      }
      let desc_raw = join_non_empty(
        [p.area, p.location, p.template_name, owner_part],
        " · ",
      )
      let tags : Array[(String, String)] = [
        (if is_en { "Point" } else { "巡检点位" }, "info"),
        point_status_tag(p, is_en),
        frequency_tag(p.frequency, is_en),
      ]
      let q : Map[String, Json] = Map([])
      q["tab"] = Json::string("points")
      q["pointId"] = Json::string(p.id)
      candidates.push({
        id: "point:\{p.id}",
        title,
        desc: clean_plain_text(desc_raw, 140),
        activity: p.last_checked_at.unwrap_or(p.updated_at),
        tags,
        open_query: q,
        score,
      })
    }
  }

  // 3. Checklist templates
  let templates = self.list_templates()
  for tpl in templates {
    let item_texts : Array[String] = []
    let item_labels : Array[String] = []
    for it in tpl.items {
      item_texts.push("\{it.label} \{it.hint}")
      if item_labels.length() < 4 {
        item_labels.push(it.label)
      }
    }
    let primary = "\{tpl.name} \{tpl.category}"
    let secondary = tpl.description
    let tertiary = item_texts.join(" ")
    let score = score_match(
      tokens,
      full_term,
      primary,
      secondary,
      tertiary,
      10,
    )
    if score > 0 {
      let desc_raw = if tpl.description != "" {
        tpl.description
      } else {
        item_labels.join(" / ")
      }
      let tags : Array[(String, String)] = [
        (if is_en { "Template" } else { "检查模板" }, "info"),
      ]
      if tpl.category != "" {
        tags.push((tpl.category, "muted"))
      }
      let item_cnt = tpl.items.length()
      tags.push(
        (
          if is_en { "\{item_cnt} items" } else { "\{item_cnt} 项" },
          "muted",
        ),
      )
      let q : Map[String, Json] = Map([])
      q["tab"] = Json::string("settings")
      q["templateId"] = Json::string(tpl.id)
      candidates.push({
        id: "template:\{tpl.id}",
        title: tpl.name,
        desc: clean_plain_text(desc_raw, 140),
        activity: tpl.updated_at,
        tags,
        open_query: q,
        score,
      })
    }
  }

  // 4. Inspection records
  let records = self.list_records(limit=200)
  for r in records {
    let ans_parts : Array[String] = []
    for a in r.answers {
      if a.status == "abnormal" || a.note != "" {
        ans_parts.push("\{a.label} \{a.value}\{a.unit} \{a.note}")
      } else {
        ans_parts.push(a.label)
      }
    }
    let primary = "\{r.point_name} \{r.point_code} \{r.template_name}"
    let secondary = "\{r.remark} \{r.point_area} \{r.inspector_name}"
    let tertiary = ans_parts.join(" ")
    let boost : Int32 = if r.result == "abnormal" { 6 } else { 3 }
    let score = score_match(
      tokens,
      full_term,
      primary,
      secondary,
      tertiary,
      boost,
    )
    if score > 0 {
      let title = if r.template_name != "" {
        "\{r.point_name} · \{r.template_name}"
      } else if r.point_code != "" {
        "\{r.point_name} (\{r.point_code})"
      } else {
        r.point_name
      }
      let inspector_part = if r.inspector_name != "" {
        if is_en {
          "Inspector: \{r.inspector_name}"
        } else {
          "巡检人：\{r.inspector_name}"
        }
      } else {
        ""
      }
      let desc_raw = join_non_empty(
        [r.remark, r.point_area, inspector_part],
        " · ",
      )
      let tags : Array[(String, String)] = [
        (if is_en { "Record" } else { "巡检记录" }, "muted"),
        if r.result == "abnormal" {
          (if is_en { "Abnormal" } else { "异常" }, "danger")
        } else {
          (if is_en { "Normal" } else { "正常" }, "success")
        },
      ]
      if r.point_area != "" {
        tags.push((r.point_area, "muted"))
      }
      let q : Map[String, Json] = Map([])
      q["tab"] = Json::string("records")
      q["recordId"] = Json::string(r.id)
      candidates.push({
        id: "record:\{r.id}",
        title,
        desc: clean_plain_text(desc_raw, 140),
        activity: r.checked_at,
        tags,
        open_query: q,
        score,
      })
    }
  }

  // Deterministic sort: score DESC, activity DESC, id ASC
  candidates.sort_by((a, b) => {
    if a.score != b.score {
      b.score - a.score
    } else {
      let time_cmp = b.activity.compare(a.activity)
      if time_cmp != 0 {
        time_cmp
      } else {
        a.id.compare(b.id)
      }
    }
  })

  let total = candidates.length()
  if offset >= total {
    return ([], false, None)
  }
  let end_idx = if offset + limit < total { offset + limit } else { total }
  let entries : Array[Json] = []
  for i = offset; i < end_idx; i = i + 1 {
    entries.push(candidates[i].to_json())
  }
  let has_more = end_idx < total
  let next_cursor : String? = if has_more {
    Some(end_idx.to_string())
  } else {
    None
  }
  (entries, has_more, next_cursor)
}
