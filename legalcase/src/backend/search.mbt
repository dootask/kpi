///|
/// Federated unified search (§1.5 protocol) for Legal Case (案件管理).
/// Enforces strict per-case visibility (`can_user_access_case`) and privilege isolation:
/// - Unauthorized users never see cases, deadlines, or documents of unassigned matters.
/// - Internal `strategy_notes`, sensitive party identifiers/contacts, and privileged documents
///   (when `!can_view_privileged` or under `conflict_hold`) are never matched or exposed.

///|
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
fn format_activity_ts(raw : String) -> String {
  let s = raw.trim().to_owned()
  if s.length() >= 19 && s[10] == 'T' {
    "\{s[:10].to_owned()} \{s[11:19].to_owned()}"
  } else {
    s
  }
}

///|
fn truncate_plain(s : String, max_chars : Int) -> String {
  let buf = StringBuilder()
  let mut count = 0
  let mut truncated = false
  for ch in s {
    if count >= max_chars {
      truncated = true
      break
    }
    if ch == '\r' || ch == '\n' || ch == '\t' {
      buf.write_char(' ')
    } else {
      buf.write_char(ch)
    }
    count += 1
  }
  if truncated {
    buf.write_char('…')
  }
  buf.to_string().trim().to_owned()
}

///|
fn split_search_tokens(raw : String) -> Array[String] {
  let out : Array[String] = []
  let buf = StringBuilder()
  for ch in raw.to_lower() {
    if ch == ' ' || ch == '\t' || ch == '\n' || ch == '\r' || ch == '\u{3000}' {
      let tok = buf.to_string()
      if tok != "" {
        out.push(tok)
        buf.reset()
      }
    } else {
      buf.write_char(ch)
    }
  }
  let last = buf.to_string()
  if last != "" {
    out.push(last)
  }
  out
}

///|
fn matches_all_tokens(haystack_lower : String, tokens : Array[String]) -> Bool {
  if tokens.is_empty() {
    return false
  }
  for tok in tokens {
    if !haystack_lower.contains(tok) {
      return false
    }
  }
  true
}

///|
fn make_tag(name : String, tone : String) -> Json {
  let m : Map[String, Json] = Map([])
  m["name"] = Json::string(name)
  m["tone"] = Json::string(tone)
  Json::object(m)
}

///|
fn case_status_tag(status : String, is_en : Bool) -> (String, String) {
  match status {
    "conflict_hold" => (if is_en { "Conflict Hold" } else { "冲突冻结" }, "danger")
    "active" => (if is_en { "Active" } else { "审理中" }, "info")
    "opened" => (if is_en { "Opened" } else { "已立项" }, "info")
    "intake" => (if is_en { "Intake" } else { "预立项" }, "muted")
    "stayed" => (if is_en { "Stayed" } else { "已中止" }, "warning")
    "pending_close" => (if is_en { "Pending Close" } else { "待结案" }, "warning")
    "closed" => (if is_en { "Closed" } else { "已归档" }, "success")
    "reopened" => (if is_en { "Reopened" } else { "已重启" }, "warning")
    _ => (status, "muted")
  }
}

///|
fn case_type_label(case_type : String, is_en : Bool) -> String {
  match case_type {
    "labor" => if is_en { "Labor" } else { "劳动争议" }
    "ip" => if is_en { "IP" } else { "知识产权" }
    "contract" => if is_en { "Contract" } else { "合同纠纷" }
    "commercial" => if is_en { "Commercial" } else { "商事仲裁" }
    "compliance" => if is_en { "Compliance" } else { "合规行政" }
    "dispute" => if is_en { "Dispute" } else { "争议解决" }
    _ => case_type
  }
}

///|
fn deadline_status_tag(status : String, is_en : Bool) -> (String, String) {
  match status {
    "overdue" => (if is_en { "Overdue" } else { "已逾期" }, "danger")
    "pending" => (if is_en { "Pending" } else { "待办" }, "warning")
    "paused" => (if is_en { "Paused" } else { "已暂停" }, "muted")
    "completed" => (if is_en { "Completed" } else { "已完成" }, "success")
    "cancelled" => (if is_en { "Cancelled" } else { "已取消" }, "muted")
    _ => (status, "muted")
  }
}

///|
fn doc_type_label(doc_type : String, is_en : Bool) -> String {
  match doc_type {
    "pleading" => if is_en { "Pleading" } else { "起诉/代理文书" }
    "defense" => if is_en { "Defense" } else { "答辩状" }
    "judgment" => if is_en { "Judgment" } else { "判决书" }
    "award" => if is_en { "Arbitral Award" } else { "裁决书" }
    "settlement" => if is_en { "Settlement" } else { "调解/和解书" }
    "legal_opinion" => if is_en { "Legal Opinion" } else { "法律意见" }
    _ => if is_en { "Document" } else { "法律文书" }
  }
}

///|
fn doc_status_tag(status : String, is_en : Bool) -> (String, String) {
  match status {
    "issued" => (if is_en { "Issued" } else { "已签发" }, "success")
    "approved" => (if is_en { "Approved" } else { "已批准" }, "success")
    "in_review" => (if is_en { "In Review" } else { "审核中" }, "warning")
    "rejected" => (if is_en { "Rejected" } else { "已退回" }, "danger")
    _ => (if is_en { "Draft" } else { "草稿" }, "muted")
  }
}

///|
fn join_non_empty(parts : Array[String], sep : String) -> String {
  let buf = StringBuilder()
  let mut first = true
  for p in parts {
    let t = p.trim().to_owned()
    if t == "" {
      continue
    }
    if !first {
      buf.write_string(sep)
    }
    buf.write_string(t)
    first = false
  }
  buf.to_string()
}

///|
fn build_search_entry(
  id : String,
  title : String,
  desc : String,
  activity : String,
  tags : Array[Json],
  open_query : Map[String, Json],
) -> Json {
  let capped_tags : Array[Json] = []
  for i = 0; i < tags.length() && i < 3; i = i + 1 {
    capped_tags.push(tags[i])
  }
  let open_obj : Map[String, Json] = Map([])
  open_obj["key"] = Json::string("home")
  open_obj["query"] = Json::object(open_query)

  let entry : Map[String, Json] = Map([])
  entry["id"] = Json::string(id)
  entry["title"] = Json::string(title)
  entry["desc"] = Json::string(desc)
  entry["activity"] = Json::string(activity)
  entry["icon"] = Json::string("")
  entry["tags"] = Json::array(capped_tags)
  entry["open"] = Json::object(open_obj)
  Json::object(entry)
}

///|
/// Execute authorized federated search across cases (with party names),
/// statutory deadlines/hearings, and non-restricted legal documents.
/// Returns `(page_entries, has_more)`.
pub fn Store::unified_search(
  self : Store,
  user : AuthUser,
  term : String,
  limit~ : Int = 10,
  offset~ : Int = 0,
  is_en~ : Bool = false,
) -> (Array[Json], Bool) raise @plugin_kit.ApiFail {
  let tokens = split_search_tokens(term.trim().to_owned())
  if tokens.is_empty() {
    return ([], false)
  }

  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{CASE_SELECT_COLS} FROM cases ORDER BY CASE status WHEN 'conflict_hold' THEN 0 WHEN 'active' THEN 1 WHEN 'opened' THEN 2 WHEN 'pending_close' THEN 3 WHEN 'intake' THEN 4 WHEN 'stayed' THEN 5 WHEN 'reopened' THEN 6 ELSE 7 END, updated_at DESC",
  )
  let all_cases : Array[CaseRecord] = []
  try {
    while stmt.step() {
      all_cases.push(read_case_row(stmt))
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("Unified search cases failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)

  // Strictly enforce per-case visibility before matching any entity
  let visible_cases : Array[(CaseRecord, Bool)] = []
  let visible_case_map : Map[String, (CaseRecord, Bool)] = Map([])
  for c in all_cases {
    let (can_read, can_priv) = self.can_user_access_case(user, c)
    if can_read {
      visible_cases.push((c, can_priv))
      visible_case_map[c.id] = (c, can_priv)
    }
  }

  let hits : Array[Json] = []

  // 1. Search visible cases (case_no, external_docket_no, title, summary, parties, forum, jurisdiction, owner, hearing_date)
  // NEVER search or expose strategy_notes or redacted party identifiers/contacts.
  for item in visible_cases {
    let (c, _) = item
    let parties = self.list_parties(c.id)
    let party_names : Array[String] = []
    for p in parties {
      if p.name.trim().to_owned() != "" {
        party_names.push(p.name)
      }
    }
    let parties_str = join_non_empty(party_names, " / ")
    let ct_zh = case_type_label(c.case_type, false)
    let ct_en = case_type_label(c.case_type, true)
    let hay = join_non_empty(
      [
        c.case_no,
        c.external_docket_no,
        c.title,
        c.summary,
        c.forum,
        c.jurisdiction,
        c.owner_name,
        c.case_type,
        ct_zh,
        ct_en,
        c.hearing_date,
        c.urgent_deadline,
        parties_str,
      ],
      " ",
    ).to_lower()

    if matches_all_tokens(hay, tokens) {
      let title = if c.case_no != "" {
        "[\{c.case_no}] \{c.title}"
      } else {
        c.title
      }
      let desc_parts : Array[String] = []
      if c.external_docket_no != "" {
        desc_parts.push(c.external_docket_no)
      }
      if parties_str != "" {
        desc_parts.push(
          if is_en { "Parties: \{parties_str}" } else { "当事人：\{parties_str}" },
        )
      }
      if c.forum != "" {
        desc_parts.push(c.forum)
      }
      if c.owner_name != "" {
        desc_parts.push(
          if is_en { "Counsel: \{c.owner_name}" } else { "经办：\{c.owner_name}" },
        )
      }
      if c.summary != "" {
        desc_parts.push(c.summary)
      }
      let desc = truncate_plain(join_non_empty(desc_parts, " · "), 140)

      let tags : Array[Json] = []
      let (st_label, st_tone) = case_status_tag(c.status, is_en)
      tags.push(make_tag(st_label, st_tone))
      let ct_label = case_type_label(c.case_type, is_en)
      if ct_label != "" {
        tags.push(make_tag(ct_label, "muted"))
      }
      if c.priority == "urgent" {
        tags.push(make_tag(if is_en { "Urgent" } else { "紧急" }, "danger"))
      } else if c.priority == "high" {
        tags.push(make_tag(if is_en { "High" } else { "高优" }, "warning"))
      } else if c.jurisdiction != "" {
        tags.push(make_tag(c.jurisdiction, "muted"))
      }

      let open_query : Map[String, Json] = Map([])
      open_query["case_id"] = Json::string(c.id)
      hits.push(
        build_search_entry(
          c.id,
          title,
          desc,
          format_activity_ts(c.updated_at),
          tags,
          open_query,
        ),
      )
    }
  }

  // 2. Search statutory deadlines & hearings belonging to visible cases
  let all_deadlines = self.list_case_deadlines()
  for dl in all_deadlines {
    if !visible_case_map.contains(dl.case_id) {
      continue
    }
    let cat_kw = if dl.category == "court_hearing" {
      "开庭 hearing court_hearing"
    } else if dl.category == "evidence_exchange" {
      "举证 evidence_exchange deadline 期限"
    } else {
      "期限 deadline \{dl.category}"
    }
    let hay = join_non_empty(
      [
        dl.title,
        dl.case_no,
        dl.case_title,
        dl.effective_due_date,
        dl.due_date,
        dl.assigned_name,
        dl.calendar_code,
        cat_kw,
      ],
      " ",
    ).to_lower()
    if matches_all_tokens(hay, tokens) {
      let title = if dl.case_no != "" {
        "[\{dl.case_no}] \{dl.title}"
      } else {
        dl.title
      }
      let desc_parts : Array[String] = []
      if dl.effective_due_date != "" {
        desc_parts.push(
          if is_en {
            "Due: \{dl.effective_due_date}"
          } else {
            "截止：\{dl.effective_due_date}"
          },
        )
      }
      if dl.case_title != "" {
        desc_parts.push(
          if is_en { "Matter: \{dl.case_title}" } else { "案件：\{dl.case_title}" },
        )
      }
      if dl.assigned_name != "" {
        desc_parts.push(
          if is_en { "Owner: \{dl.assigned_name}" } else { "负责：\{dl.assigned_name}" },
        )
      }
      let desc = truncate_plain(join_non_empty(desc_parts, " · "), 140)

      let tags : Array[Json] = []
      if dl.category == "court_hearing" {
        tags.push(make_tag(if is_en { "Hearing" } else { "开庭" }, "warning"))
      } else {
        tags.push(make_tag(if is_en { "Deadline" } else { "法定期限" }, "info"))
      }
      let (ds_label, ds_tone) = deadline_status_tag(dl.status, is_en)
      tags.push(make_tag(ds_label, ds_tone))
      if dl.effective_due_date != "" {
        tags.push(make_tag(dl.effective_due_date, "muted"))
      }

      let open_query : Map[String, Json] = Map([])
      open_query["case_id"] = Json::string(dl.case_id)
      open_query["detail_tab"] = Json::string("deadlines")
      hits.push(
        build_search_entry(
          dl.id,
          title,
          desc,
          format_activity_ts(dl.updated_at),
          tags,
          open_query,
        ),
      )
    }
  }

  // 3. Search authorized legal documents (strictly filtering privileged docs when !can_priv)
  for item in visible_cases {
    let (c, can_priv) = item
    let docs = self.list_documents(c.id)
    for d in docs {
      if !can_priv && is_privileged_level(d.privilege_level) {
        continue
      }
      let dt_zh = doc_type_label(d.doc_type, false)
      let dt_en = doc_type_label(d.doc_type, true)
      let hay = join_non_empty(
        [
          d.doc_no,
          d.title,
          d.doc_type,
          dt_zh,
          dt_en,
          d.created_by_name,
          c.case_no,
          c.title,
        ],
        " ",
      ).to_lower()
      if matches_all_tokens(hay, tokens) {
        let title = if d.doc_no != "" {
          "[\{d.doc_no}] \{d.title}"
        } else {
          d.title
        }
        let desc_parts : Array[String] = []
        if c.case_no != "" || c.title != "" {
          desc_parts.push(
            if is_en {
              "Matter: \{c.case_no} \{c.title}"
            } else {
              "案件：\{c.case_no} \{c.title}"
            },
          )
        }
        desc_parts.push("Rev \{d.current_revision_no}")
        if d.created_by_name != "" {
          desc_parts.push(d.created_by_name)
        }
        let desc = truncate_plain(join_non_empty(desc_parts, " · "), 140)

        let tags : Array[Json] = []
        tags.push(make_tag(doc_type_label(d.doc_type, is_en), "info"))
        let (st_label, st_tone) = doc_status_tag(d.status, is_en)
        tags.push(make_tag(st_label, st_tone))
        if c.case_no != "" {
          tags.push(make_tag(c.case_no, "muted"))
        }

        let open_query : Map[String, Json] = Map([])
        open_query["case_id"] = Json::string(c.id)
        open_query["detail_tab"] = Json::string("documents")
        hits.push(
          build_search_entry(
            d.id,
            title,
            desc,
            format_activity_ts(d.updated_at),
            tags,
            open_query,
          ),
        )
      }
    }
  }

  let total = hits.length()
  let safe_offset = if offset < 0 { 0 } else { offset }
  let safe_limit = if limit < 1 {
    1
  } else if limit > 50 {
    50
  } else {
    limit
  }
  let page : Array[Json] = []
  let end_idx = if safe_offset + safe_limit < total {
    safe_offset + safe_limit
  } else {
    total
  }
  for i = safe_offset; i < end_idx; i = i + 1 {
    page.push(hits[i])
  }
  let has_more = page.length() > 0 && end_idx < total
  (page, has_more)
}
