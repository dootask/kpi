///|
/// Federated search (contract 1.5) for Forms and Submissions with strict per-user visibility filtering.

///|
fn array_contains_int32(arr : Array[Int32], target : Int32) -> Bool {
  for item in arr {
    if item == target {
      return true
    }
  }
  false
}

///|
/// Whether `user` can see `form` in federated search results.
/// - Admins see all forms.
/// - Creators and notification subscribers see their forms (including drafts).
/// - System/legacy forms without a creator (`creator_id == 0`) are visible to workspace members.
/// - Regular workspace members see non-draft forms (published/paused/archived), never others' drafts.
pub fn can_user_view_form(form : FormDTO, user : AuthUser) -> Bool {
  if user.is_admin {
    return true
  }
  if form.creator_id == user.userid || form.creator_id == 0 {
    return true
  }
  if array_contains_int32(form.settings.notify_user_ids, user.userid) {
    return true
  }
  form.status != "draft"
}

///|
/// Whether `user` can view all submissions of `form`.
pub fn can_user_view_all_submissions(form : FormDTO, user : AuthUser) -> Bool {
  if user.is_admin {
    return true
  }
  if form.creator_id == user.userid {
    return true
  }
  array_contains_int32(form.settings.notify_user_ids, user.userid)
}

///|
/// Whether `user` can see a specific submission `resp` of `form`.
/// - Must be able to view `form`.
/// - Admins, form creators, and notification subscribers can view all submissions of `form`.
/// - Regular members can only view their own non-anonymous submissions.
pub fn can_user_view_submission(
  form : FormDTO,
  resp : FormResponseDTO,
  user : AuthUser,
) -> Bool {
  if !can_user_view_form(form, user) {
    return false
  }
  if can_user_view_all_submissions(form, user) {
    return true
  }
  !resp.is_anonymous && resp.submitter_id == Some(user.userid)
}

///|
fn parse_limit_param(raw : String?) -> Int {
  match raw {
    None => 10
    Some(v) => {
      let s = v.trim().to_owned()
      if s == "" {
        return 10
      }
      let parsed = @string.parse_int(s) catch { _ => return 10 }
      if parsed < 1 {
        1
      } else if parsed > 50 {
        50
      } else {
        parsed
      }
    }
  }
}

///|
fn parse_cursor_param(raw : String?) -> Int {
  match raw {
    None => 0
    Some(v) => {
      let s = v.trim().to_owned()
      if s == "" {
        return 0
      }
      let parsed = @string.parse_int(s) catch { _ => return 0 }
      if parsed < 0 {
        0
      } else if parsed > 100000 {
        100000
      } else {
        parsed
      }
    }
  }
}

///|
fn clean_plain_text(raw : String) -> String {
  let buf = StringBuilder()
  let mut in_tag = false
  let mut prev_space = true
  for ch in raw {
    if ch == '<' {
      in_tag = true
      continue
    }
    if in_tag {
      if ch == '>' {
        in_tag = false
        if !prev_space {
          buf.write_char(' ')
          prev_space = true
        }
      }
      continue
    }
    if ch == '\r' || ch == '\n' || ch == '\t' || ch == ' ' {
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
fn truncate_chars(text : String, max_chars : Int) -> String {
  let chars : Array[Char] = []
  for ch in text {
    chars.push(ch)
  }
  if chars.length() <= max_chars {
    return text
  }
  let buf = StringBuilder()
  let keep = if max_chars > 1 { max_chars - 1 } else { max_chars }
  for i in 0..<keep {
    buf.write_char(chars[i])
  }
  if max_chars > 1 {
    buf.write_char('…')
  }
  buf.to_string()
}

///|
fn build_excerpt(raw : String, term_lower : String, max_chars~ : Int = 140) -> String {
  let clean = clean_plain_text(raw)
  if clean == "" {
    return ""
  }
  let chars : Array[Char] = []
  for ch in clean {
    chars.push(ch)
  }
  if chars.length() <= max_chars {
    return clean
  }
  let lower_chars : Array[Char] = []
  for ch in clean.to_lower() {
    lower_chars.push(ch)
  }
  let needle_chars : Array[Char] = []
  for ch in term_lower {
    needle_chars.push(ch)
  }
  let mut match_idx = -1
  if !needle_chars.is_empty() && needle_chars.length() <= lower_chars.length() {
    let limit_i = lower_chars.length() - needle_chars.length()
    for i = 0; i <= limit_i; i = i + 1 {
      let mut ok = true
      for j in 0..<needle_chars.length() {
        if lower_chars[i + j] != needle_chars[j] {
          ok = false
          break
        }
      }
      if ok {
        match_idx = i
        break
      }
    }
  }
  if match_idx <= 20 {
    return truncate_chars(clean, max_chars)
  }
  let start = if match_idx > 32 { match_idx - 32 } else { 0 }
  let end = if start + max_chars - 2 < chars.length() {
    start + max_chars - 2
  } else {
    chars.length()
  }
  let buf = StringBuilder()
  if start > 0 {
    buf.write_char('…')
  }
  for i in start..<end {
    buf.write_char(chars[i])
  }
  if end < chars.length() {
    buf.write_char('…')
  }
  buf.to_string()
}

///|
fn status_label_and_tone(status : String, is_en : Bool) -> (String, String) {
  match status {
    "published" => (if is_en { "Published" } else { "收集中" }, "success")
    "draft" => (if is_en { "Draft" } else { "草稿" }, "muted")
    "paused" => (if is_en { "Paused" } else { "已暂停" }, "warning")
    "archived" => (if is_en { "Archived" } else { "已归档" }, "muted")
    _ => (status, "muted")
  }
}

///|
fn make_search_tag(name : String, tone : String) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["name"] = Json::string(name)
  obj["tone"] = Json::string(tone)
  Json::object(obj)
}

///|
fn format_search_answer_value(
  field : FormField,
  val_opt : Json?,
  is_en : Bool,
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
    return if is_en {
      if agreed { "Agreed" } else { "Not agreed" }
    } else if agreed {
      "已同意"
    } else {
      "未勾选"
    }
  }
  if field.ftype == "signature" {
    return if is_en { "Signed" } else { "已签名" }
  }
  if field.ftype == "datetime" {
    return clean_plain_text(json_value_to_string(val).replace_all(old="T", new=" "))
  }
  let fmt_opt = (s : String) => {
    if is_other_option_value(s) {
      let txt = extract_other_option_text(s).trim().to_owned()
      if is_en {
        if txt != "" { "Other: \{txt}" } else { "Other" }
      } else if txt != "" {
        "其他：\{txt}"
      } else {
        "其他"
      }
    } else {
      s
    }
  }
  match val {
    Array(items) => {
      let parts : Array[String] = []
      for item in items {
        match item {
          Object(m) => {
            let nm = json_str(m, "name", "").trim().to_owned()
            if nm != "" {
              parts.push(nm)
            }
          }
          _ => {
            let txt = fmt_opt(json_value_to_string(item)).trim().to_owned()
            if txt != "" {
              parts.push(txt)
            }
          }
        }
      }
      clean_plain_text(parts.join(if is_en { ", " } else { "、" }))
    }
    _ => clean_plain_text(fmt_opt(json_value_to_string(val)))
  }
}

///|
priv struct UnifiedSearchCandidate {
  rank : Int // lower is higher priority (1..4)
  activity : String
  id : String
  entry : Json
}

///|
fn compare_candidates(
  a : UnifiedSearchCandidate,
  b : UnifiedSearchCandidate,
) -> Int {
  if a.rank != b.rank {
    return if a.rank < b.rank { -1 } else { 1 }
  }
  if a.activity != b.activity {
    // Descending activity (newer first)
    return if a.activity > b.activity { -1 } else { 1 }
  }
  if a.id < b.id {
    -1
  } else if a.id > b.id {
    1
  } else {
    0
  }
}

///|
fn build_form_entry(
  form : FormDTO,
  term_lower : String,
  is_en : Bool,
) -> Json {
  let desc = if clean_plain_text(form.description) != "" {
    build_excerpt(form.description, term_lower, max_chars=140)
  } else {
    let field_titles : Array[String] = []
    for f in form.fields {
      if f.ftype == "section" || f.ftype == "page_break" {
        continue
      }
      let ft = clean_plain_text(f.title)
      if ft != "" {
        field_titles.push(ft)
        if field_titles.length() >= 5 {
          break
        }
      }
    }
    let summary = if !field_titles.is_empty() {
      let sep = if is_en { ", " } else { "、" }
      let joined = field_titles.join(sep)
      if is_en {
        "Fields: \{joined}"
      } else {
        "包含题目：\{joined}"
      }
    } else if is_en {
      "\{form.response_count} responses"
    } else {
      "共 \{form.response_count} 份回复"
    }
    truncate_chars(summary, 140)
  }

  let activity = if form.updated_at != "" {
    form.updated_at
  } else {
    form.created_at
  }

  let tags : Array[Json] = []
  tags.push(make_search_tag(if is_en { "Form" } else { "表单" }, "info"))
  let (st_label, st_tone) = status_label_and_tone(form.status, is_en)
  tags.push(make_search_tag(st_label, st_tone))
  if form.settings.access_mode == "password" {
    tags.push(
      make_search_tag(if is_en { "Password" } else { "密码访问" }, "warning"),
    )
  } else if form.settings.access_mode == "internal" {
    tags.push(
      make_search_tag(if is_en { "Internal" } else { "仅内部" }, "info"),
    )
  } else if form.response_count > 0 {
    let cnt_label = if is_en {
      "\{form.response_count} responses"
    } else {
      "\{form.response_count} 份回复"
    }
    tags.push(make_search_tag(cnt_label, "muted"))
  }

  let open_query : Map[String, Json] = Map([])
  open_query["form_id"] = Json::string(form.id)
  open_query["tab"] = Json::string("design")
  let open_obj : Map[String, Json] = Map([])
  open_obj["key"] = Json::string("home")
  open_obj["query"] = Json::object(open_query)

  let entry : Map[String, Json] = Map([])
  entry["id"] = Json::string(form.id)
  entry["title"] = Json::string(clean_plain_text(form.title))
  entry["desc"] = Json::string(desc)
  entry["activity"] = Json::string(activity)
  entry["icon"] = Json::string("")
  entry["tags"] = Json::array(tags)
  entry["open"] = Json::object(open_obj)
  Json::object(entry)
}

///|
fn build_submission_entry(
  form : FormDTO,
  resp : FormResponseDTO,
  matched_snippet : String,
  fallback_summary : String,
  term_lower : String,
  is_en : Bool,
) -> Json {
  let display_submitter = if resp.is_anonymous {
    if is_en { "Anonymous" } else { "匿名成员" }
  } else {
    let nm = clean_plain_text(resp.submitter_name)
    if nm != "" { nm } else if is_en { "Guest" } else { "外部访客" }
  }
  let form_title = clean_plain_text(form.title)
  let title = "\{display_submitter} - \{form_title}"

  let raw_desc = if matched_snippet != "" {
    matched_snippet
  } else if fallback_summary != "" {
    fallback_summary
  } else if resp.receipt_code is Some(rc) && rc != "" {
    if is_en { "Receipt: \{rc}" } else { "回执编号：\{rc}" }
  } else {
    form_title
  }
  let desc = build_excerpt(raw_desc, term_lower, max_chars=140)

  let tags : Array[Json] = []
  tags.push(
    make_search_tag(if is_en { "Submission" } else { "提交记录" }, "info"),
  )
  if resp.receipt_code is Some(rc) && rc.trim().to_owned() != "" && tags.length() < 3 {
    tags.push(make_search_tag(rc.trim().to_owned(), "muted"))
  }
  if resp.linked_task_id is Some(tid) && tid > 0 && tags.length() < 3 {
    tags.push(
      make_search_tag(
        if is_en { "Task #\{tid}" } else { "任务 #\{tid}" },
        "success",
      ),
    )
  }
  if resp.is_anonymous && tags.length() < 3 {
    tags.push(
      make_search_tag(if is_en { "Anonymous" } else { "匿名提交" }, "muted"),
    )
  }

  let open_query : Map[String, Json] = Map([])
  open_query["form_id"] = Json::string(form.id)
  open_query["submission_id"] = Json::string(resp.id)
  open_query["tab"] = Json::string("responses")
  let open_obj : Map[String, Json] = Map([])
  open_obj["key"] = Json::string("home")
  open_obj["query"] = Json::object(open_query)

  let entry : Map[String, Json] = Map([])
  entry["id"] = Json::string(resp.id)
  entry["title"] = Json::string(title)
  entry["desc"] = Json::string(desc)
  entry["activity"] = Json::string(resp.submitted_at)
  entry["icon"] = Json::string("")
  entry["tags"] = Json::array(tags)
  entry["open"] = Json::object(open_obj)
  Json::object(entry)
}

///|
/// Execute federated search across visible forms and visible submissions for `user`.
/// Returns `(entries_page, is_paginated, next_cursor_opt)`.
pub fn Store::unified_search(
  self : Store,
  user : AuthUser,
  raw_term : String,
  limit : Int,
  offset : Int,
  is_en~ : Bool = false,
) -> (Array[Json], Bool, String?) raise @plugin_kit.ApiFail {
  let term = raw_term.trim().to_owned()
  if term == "" {
    return ([], false, None)
  }
  let term_lower = term.to_lower()

  let all_forms = self.list_forms()
  let visible_forms : Array[FormDTO] = []
  let visible_by_id : Map[String, FormDTO] = Map([])
  let title_matched_forms : Map[String, Bool] = Map([])
  let candidates : Array[UnifiedSearchCandidate] = []

  // 1. Search visible forms
  for form in all_forms {
    if !can_user_view_form(form, user) {
      continue
    }
    visible_forms.push(form)
    visible_by_id[form.id] = form

    let title_lower = form.title.to_lower()
    let desc_lower = form.description.to_lower()
    let token_lower = form.share_token.to_lower()
    let status_lower = form.status.to_lower()
    let creator_lower = form.creator_name.to_lower()
    let (st_zh, _) = status_label_and_tone(form.status, false)
    let (st_en, _) = status_label_and_tone(form.status, true)

    let mut matched_rank = 0
    if title_lower.contains(term_lower) {
      matched_rank = 1
      title_matched_forms[form.id] = true
    } else if desc_lower.contains(term_lower) ||
      token_lower.contains(term_lower) ||
      status_lower.contains(term_lower) ||
      st_zh.to_lower().contains(term_lower) ||
      st_en.to_lower().contains(term_lower) ||
      creator_lower.contains(term_lower) {
      matched_rank = 2
    } else {
      for f in form.fields {
        if f.title.to_lower().contains(term_lower) {
          matched_rank = 2
          break
        }
      }
    }

    if matched_rank > 0 {
      let activity = if form.updated_at != "" {
        form.updated_at
      } else {
        form.created_at
      }
      candidates.push({
        rank: matched_rank,
        activity,
        id: form.id,
        entry: build_form_entry(form, term_lower, is_en),
      })
    }
  }

  // 2. Search visible submissions
  if !visible_forms.is_empty() {
    let stmt = self.conn.prepare(
      "SELECT \{RESP_SELECT_COLS} FROM form_responses ORDER BY submitted_at DESC LIMIT 1000",
    ) catch {
      e =>
        raise @plugin_kit.Internal(
          "unified_search responses: \{@debug.to_string(e)}",
        )
    }
    defer (stmt.finalize() catch { _ => () })

    while (stmt.step() catch {
      e =>
        raise @plugin_kit.Internal(
          "unified_search responses step: \{@debug.to_string(e)}",
        )
    }) {
      let resp = read_response_row(stmt)
      let form = match visible_by_id.get(resp.form_id) {
        Some(f) => f
        None => continue
      }
      if !can_user_view_submission(form, resp, user) {
        continue
      }

      let display_submitter_zh = if resp.is_anonymous {
        "匿名成员"
      } else {
        resp.submitter_name
      }
      let display_submitter_en = if resp.is_anonymous {
        "Anonymous"
      } else {
        resp.submitter_name
      }
      let receipt = resp.receipt_code.unwrap_or("")
      let linked_title = resp.linked_task_title.unwrap_or("")

      let mut direct_match = display_submitter_zh.to_lower().contains(term_lower) ||
        display_submitter_en.to_lower().contains(term_lower) ||
        receipt.to_lower().contains(term_lower) ||
        linked_title.to_lower().contains(term_lower)

      let mut matched_snippet = ""
      let qa_summaries : Array[String] = []
      let kv_sep = if is_en { ": " } else { "：" }
      let field_sep = if is_en { "; " } else { "；" }

      for f in form.fields {
        if f.ftype == "section" || f.ftype == "page_break" {
          continue
        }
        let val_txt = format_search_answer_value(f, resp.answers.get(f.id), is_en)
        if val_txt == "" {
          continue
        }
        let pair = "\{clean_plain_text(f.title)}\{kv_sep}\{val_txt}"
        if qa_summaries.length() < 4 {
          qa_summaries.push(pair)
        }
        if val_txt.to_lower().contains(term_lower) {
          direct_match = true
          if matched_snippet == "" {
            matched_snippet = pair
          }
        }
      }

      let form_title_hit = title_matched_forms.contains(form.id)
      if direct_match || form_title_hit {
        let rank = if direct_match { 3 } else { 4 }
        let fallback_summary = qa_summaries.join(field_sep)
        candidates.push({
          rank,
          activity: resp.submitted_at,
          id: resp.id,
          entry: build_submission_entry(
            form,
            resp,
            matched_snippet,
            fallback_summary,
            term_lower,
            is_en,
          ),
        })
      }
    }
  }

  candidates.sort_by(compare_candidates)

  let total = candidates.length()
  if offset >= total {
    return ([], false, None)
  }
  let end_idx = if offset + limit < total { offset + limit } else { total }
  let page_entries : Array[Json] = []
  for i = offset; i < end_idx; i = i + 1 {
    page_entries.push(candidates[i].entry)
  }
  let has_more = total > offset + limit
  let next_cursor : String? = if has_more {
    Some((offset + limit).to_string())
  } else {
    None
  }
  (page_entries, has_more, next_cursor)
}
