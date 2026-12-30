///|
/// Federated unified search (`GET /api/unified-search`) for Internal Audit (contract §1.5).
/// Searches audit projects, findings, remediation actions, and workpapers with strict RBAC isolation:
/// - Inactive users receive zero results.
/// - Audit projects and workpapers require `can_user_view_project` (which requires
///   `can_access_audit_workspace()` + domain/lead/reviewer visibility; system admins without
///   audit roles, auditees, and outsiders NEVER see projects or workpapers).
/// - Findings enforce `can_user_view_finding` (auditees never see draft findings or findings
///   outside their assignments).
/// - Remediation actions enforce domain isolation for audit team members and strict
///   non-draft + owner/auditee isolation for auditees.

///|
priv struct UnifiedSearchCandidate {
  score : Int
  updated_at : String
  id : String
  json : Json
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
fn truncate_plain(raw : String, max_chars : Int) -> String {
  let clean = raw.trim().to_owned()
  let buf = StringBuilder()
  let mut count = 0
  let mut prev_space = false
  for ch in clean {
    let c = if ch == '\n' || ch == '\r' || ch == '\t' { ' ' } else { ch }
    if c == ' ' {
      if prev_space {
        continue
      }
      prev_space = true
    } else {
      prev_space = false
    }
    if count >= max_chars {
      buf.write_string("…")
      break
    }
    buf.write_char(c)
    count += 1
  }
  buf.to_string().trim().to_owned()
}

///|
fn format_activity_ts(iso : String) -> String {
  let s = iso.trim().to_owned()
  if s == "" {
    return ""
  }
  let buf = StringBuilder()
  let mut n = 0
  for ch in s {
    if n >= 19 {
      break
    }
    if ch == 'T' {
      buf.write_char(' ')
    } else if ch == 'Z' {
      break
    } else {
      buf.write_char(ch)
    }
    n += 1
  }
  buf.to_string()
}

///|
fn split_search_tokens(term : String) -> Array[String] {
  let tokens : Array[String] = []
  let buf = StringBuilder()
  for ch in term.to_lower() {
    if ch == ' ' || ch == '\t' || ch == '\n' || ch == '\r' || ch == '　' {
      let tok = buf.to_string()
      if tok != "" {
        tokens.push(tok)
        buf.reset()
      }
    } else {
      buf.write_char(ch)
    }
  }
  let last = buf.to_string()
  if last != "" {
    tokens.push(last)
  }
  tokens
}

///|
fn all_tokens_match(haystack : String, tokens : Array[String]) -> Bool {
  if tokens.is_empty() {
    return false
  }
  for tok in tokens {
    if !haystack.contains(tok) {
      return false
    }
  }
  true
}

///|
fn make_search_tag(name : String, tone : String) -> Json {
  let m : Map[String, Json] = Map([])
  m["name"] = Json::string(name)
  m["tone"] = Json::string(tone)
  Json::object(m)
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
fn project_status_meta(status : String) -> (String, String, String) {
  match status {
    "draft" => ("草稿", "Draft", "muted")
    "approved" => ("已核准", "Approved", "info")
    "fieldwork" => ("外勤中", "Fieldwork", "info")
    "review" => ("复核中", "In Review", "warning")
    "reported" => ("已出报告", "Reported", "info")
    "followup" => ("整改跟踪", "Follow-up", "warning")
    "closed" => ("已关闭", "Closed", "success")
    "aborted" => ("已中止", "Aborted", "muted")
    other => (other, other, "muted")
  }
}

///|
fn risk_level_meta(level : String) -> (String, String, String) {
  match level {
    "critical" => ("严重", "Critical", "danger")
    "high" => ("高风险", "High", "danger")
    "medium" => ("中风险", "Medium", "warning")
    "low" => ("低风险", "Low", "muted")
    other => (other, other, "muted")
  }
}

///|
fn finding_status_meta(status : String) -> (String, String, String) {
  match status {
    "draft" => ("草稿", "Draft", "muted")
    "fact_check" => ("事实确认", "Fact Check", "warning")
    "issued" => ("已下发", "Issued", "info")
    "remediating" => ("整改中", "Remediating", "warning")
    "verification" => ("待验证", "Verification", "info")
    "closed" => ("已关闭", "Closed", "success")
    "reopened" => ("已复开", "Reopened", "danger")
    other => (other, other, "muted")
  }
}

///|
fn action_status_meta(status : String) -> (String, String, String) {
  match status {
    "open" => ("待整改", "Open", "warning")
    "submitted" => ("待验证", "Submitted", "info")
    "verified" => ("已验证", "Verified", "success")
    "cancelled" => ("已取消", "Cancelled", "muted")
    other => (other, other, "muted")
  }
}

///|
fn workpaper_status_meta(status : String) -> (String, String, String) {
  match status {
    "draft" => ("草稿", "Draft", "muted")
    "submitted" => ("待复核", "Submitted", "warning")
    "accepted" => ("已复核", "Accepted", "success")
    other => (other, other, "muted")
  }
}

///|
fn workpaper_conclusion_meta(conclusion : String) -> (String, String, String) {
  match conclusion {
    "effective" => ("控制有效", "Effective", "success")
    "exception" => ("存在例外", "Exception", "danger")
    "na" => ("不适用", "N/A", "muted")
    "pending" => ("待结论", "Pending", "muted")
    other => (other, other, "muted")
  }
}

///|
/// Unified federated search across audit projects, findings, remediation actions, and workpapers.
pub fn Store::unified_search(
  self : Store,
  user : AuthUser,
  term : String,
  limit~ : Int = 10,
  cursor~ : Int = 0,
  is_en~ : Bool = false,
) -> Json raise @plugin_kit.ApiFail {
  let clamped_limit = if limit < 1 {
    1
  } else if limit > 50 {
    50
  } else {
    limit
  }
  let offset = if cursor < 0 { 0 } else { cursor }
  let clean_term = term.trim().to_owned()

  if clean_term == "" || !user.active {
    let empty : Map[String, Json] = Map([])
    empty["entries"] = Json::array([])
    empty["isPaginated"] = Json::boolean(false)
    empty["cursor"] = Json::null()
    return Json::object(empty)
  }

  let tokens = split_search_tokens(clean_term)
  let kw_lower = clean_term.to_lower()
  let candidates : Array[UnifiedSearchCandidate] = []
  let visible_projects : Map[String, AuditProjectRecord] = Map([])

  // 1. Audit Projects (内审项目) — strictly requires can_user_view_project
  if user.can_access_audit_workspace() {
    let p_stmt = prepare_stmt(
      self.conn,
      "SELECT id, workspace_id, domain_id, COALESCE(plan_id,''), code, name, theme, department, risk_level, scope_json, conflict_user_ids_json, budget_hours, lead_id, lead_name, reviewer_id, reviewer_name, original_due_date, due_date, status, abort_reason, row_version, created_at, updated_at FROM audit_projects WHERE workspace_id = ? ORDER BY updated_at DESC",
    )
    bind_str(p_stmt, 1, DEFAULT_WORKSPACE_ID)
    try {
      while p_stmt.step() {
        let p = scan_project(p_stmt)
        if !self.can_user_view_project(p, user) {
          continue
        }
        visible_projects[p.id] = p

        let (st_zh, st_en, st_tone) = project_status_meta(p.status)
        let (rk_zh, rk_en, rk_tone) = risk_level_meta(p.risk_level)

        let hay = (p.code +
          " " +
          p.name +
          " " +
          p.theme +
          " " +
          p.department +
          " " +
          p.lead_name +
          " " +
          p.reviewer_name +
          " " +
          p.domain_id +
          " " +
          p.risk_level +
          " " +
          rk_zh +
          " " +
          rk_en +
          " " +
          p.status +
          " " +
          st_zh +
          " " +
          st_en).to_lower()

        if !all_tokens_match(hay, tokens) {
          continue
        }

        let mut score = 45
        if p.code.to_lower() == kw_lower {
          score = 100
        } else if p.code.to_lower().contains(kw_lower) {
          score = 88
        } else if p.name.to_lower().contains(kw_lower) {
          score = 78
        } else if p.department.to_lower().contains(kw_lower) ||
          p.theme.to_lower().contains(kw_lower) ||
          p.lead_name.to_lower().contains(kw_lower) {
          score = 65
        }

        let title = if p.name != "" { "\{p.code} · \{p.name}" } else { p.code }
        let people = join_non_empty([p.lead_name, p.reviewer_name], " / ")
        let desc = truncate_plain(
          join_non_empty([p.department, p.theme, people], " · "),
          160,
        )

        let tags : Array[Json] = [
          make_search_tag(if is_en { "Audit Project" } else { "内审项目" }, "info"),
          make_search_tag(if is_en { st_en } else { st_zh }, st_tone),
          make_search_tag(if is_en { rk_en } else { rk_zh }, rk_tone),
        ]

        let open_q : Map[String, Json] = Map([])
        open_q["tab"] = Json::string("workpapers")
        open_q["project_id"] = Json::string(p.id)
        let open_obj : Map[String, Json] = Map([])
        open_obj["key"] = Json::string("home")
        open_obj["query"] = Json::object(open_q)

        let entry_id = "project:\{p.id}"
        let entry : Map[String, Json] = Map([])
        entry["id"] = Json::string(entry_id)
        entry["title"] = Json::string(title)
        entry["desc"] = Json::string(desc)
        entry["activity"] = Json::string(format_activity_ts(p.updated_at))
        entry["icon"] = Json::string("")
        entry["tags"] = Json::array(tags)
        entry["open"] = Json::object(open_obj)

        candidates.push({
          score,
          updated_at: p.updated_at,
          id: entry_id,
          json: Json::object(entry),
        })
      }
    } catch {
      _ => ()
    }
    finish_stmt(p_stmt)
  }

  // 2. Audit Findings (审计发现) — strictly enforces can_user_view_finding
  let f_stmt = prepare_stmt(
    self.conn,
    "SELECT f.id, f.project_id, p.code, p.name, f.workpaper_id, f.sample_id, COALESCE(si.source_key,''), f.code, f.title, f.facts, f.criteria, f.impact, f.recommendation, f.severity, f.fact_status, f.status, f.auditee_id, f.auditee_name, f.risk_accepted, f.risk_acceptance_id, f.closed_at, f.reopen_count, f.row_version, f.created_at, f.updated_at, p.domain_id FROM findings f JOIN audit_projects p ON p.id = f.project_id LEFT JOIN sample_items si ON si.id = f.sample_id WHERE f.workspace_id = ? ORDER BY f.updated_at DESC",
  )
  bind_str(f_stmt, 1, DEFAULT_WORKSPACE_ID)
  try {
    while f_stmt.step() {
      let f = scan_finding(f_stmt)
      let dom = col_str(f_stmt, 25)
      if !self.can_user_view_finding(f, dom, user) {
        continue
      }

      let (st_zh, st_en, st_tone) = finding_status_meta(f.status)
      let (sv_zh, sv_en, sv_tone) = risk_level_meta(f.severity)

      let hay = (f.code +
        " " +
        f.title +
        " " +
        f.facts +
        " " +
        f.criteria +
        " " +
        f.impact +
        " " +
        f.recommendation +
        " " +
        f.project_code +
        " " +
        f.project_name +
        " " +
        f.auditee_name +
        " " +
        f.sample_source_key +
        " " +
        f.severity +
        " " +
        sv_zh +
        " " +
        sv_en +
        " " +
        f.status +
        " " +
        st_zh +
        " " +
        st_en).to_lower()

      if !all_tokens_match(hay, tokens) {
        continue
      }

      let mut score = 42
      if f.code.to_lower() == kw_lower ||
        (f.sample_source_key != "" && f.sample_source_key.to_lower() == kw_lower) {
        score = 98
      } else if f.code.to_lower().contains(kw_lower) ||
        (f.sample_source_key != "" &&
          f.sample_source_key.to_lower().contains(kw_lower)) {
        score = 86
      } else if f.title.to_lower().contains(kw_lower) {
        score = 76
      } else if f.facts.to_lower().contains(kw_lower) ||
        f.auditee_name.to_lower().contains(kw_lower) ||
        f.project_code.to_lower().contains(kw_lower) {
        score = 62
      }

      let title = if f.title != "" { "\{f.code} · \{f.title}" } else { f.code }
      let desc = truncate_plain(
        join_non_empty([f.project_code, f.auditee_name, f.facts], " · "),
        160,
      )

      let tags : Array[Json] = [
        make_search_tag(if is_en { "Finding" } else { "审计发现" }, "info"),
        make_search_tag(if is_en { sv_en } else { sv_zh }, sv_tone),
        make_search_tag(if is_en { st_en } else { st_zh }, st_tone),
      ]

      let open_q : Map[String, Json] = Map([])
      open_q["tab"] = Json::string("findings")
      open_q["project_id"] = Json::string(f.project_id)
      open_q["finding_id"] = Json::string(f.id)
      let open_obj : Map[String, Json] = Map([])
      open_obj["key"] = Json::string("home")
      open_obj["query"] = Json::object(open_q)

      let entry_id = "finding:\{f.id}"
      let entry : Map[String, Json] = Map([])
      entry["id"] = Json::string(entry_id)
      entry["title"] = Json::string(title)
      entry["desc"] = Json::string(desc)
      entry["activity"] = Json::string(format_activity_ts(f.updated_at))
      entry["icon"] = Json::string("")
      entry["tags"] = Json::array(tags)
      entry["open"] = Json::object(open_obj)

      candidates.push({
        score,
        updated_at: f.updated_at,
        id: entry_id,
        json: Json::object(entry),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(f_stmt)

  // 3. Remediation / Corrective Actions (整改项) — domain isolation for audit team,
  //    strict non-draft + owner/auditee isolation for auditees
  let a_stmt = prepare_stmt(
    self.conn,
    "SELECT a.id, a.finding_id, a.project_id, a.title, a.action_type, a.owner_id, a.owner_name, a.original_due, a.current_due, a.status, a.completion_note, a.updated_at, f.code, f.title, f.status, f.auditee_id, p.code, p.name, p.domain_id FROM actions a JOIN findings f ON f.id = a.finding_id JOIN audit_projects p ON p.id = a.project_id WHERE a.workspace_id = ? ORDER BY a.updated_at DESC",
  )
  bind_str(a_stmt, 1, DEFAULT_WORKSPACE_ID)
  try {
    while a_stmt.step() {
      let aid = col_str(a_stmt, 0)
      let finding_id = col_str(a_stmt, 1)
      let project_id = col_str(a_stmt, 2)
      let atitle = col_str(a_stmt, 3)
      let action_type = col_str(a_stmt, 4)
      let owner_id = col_int(a_stmt, 5)
      let owner_name = col_str(a_stmt, 6)
      let original_due = col_str(a_stmt, 7)
      let current_due = col_str(a_stmt, 8)
      let astatus = col_str(a_stmt, 9)
      let completion_note = col_str(a_stmt, 10)
      let updated_at = col_str(a_stmt, 11)
      let finding_code = col_str(a_stmt, 12)
      let finding_title = col_str(a_stmt, 13)
      let finding_status = col_str(a_stmt, 14)
      let finding_auditee_id = col_int(a_stmt, 15)
      let project_code = col_str(a_stmt, 16)
      let project_name = col_str(a_stmt, 17)
      let dom = col_str(a_stmt, 18)

      let can_view_action = if user.can_access_audit_workspace() {
        user.domain_id == "*" ||
        user.domain_id == "internal_audit" ||
        user.domain_id == "" ||
        user.domain_id == dom
      } else {
        finding_status != "draft" &&
        (owner_id == user.userid || finding_auditee_id == user.userid)
      }
      if !can_view_action {
        continue
      }

      let (st_zh, st_en, st_tone) = action_status_meta(astatus)
      let type_zh = if action_type == "interim" { "临时措施" } else { "长期措施" }
      let type_en = if action_type == "interim" { "Interim" } else { "Long-term" }
      let is_extended = current_due != "" &&
        original_due != "" &&
        current_due != original_due

      let hay = (atitle +
        " " +
        owner_name +
        " " +
        completion_note +
        " " +
        action_type +
        " " +
        type_zh +
        " " +
        type_en +
        " " +
        astatus +
        " " +
        st_zh +
        " " +
        st_en +
        " " +
        finding_code +
        " " +
        finding_title +
        " " +
        project_code +
        " " +
        project_name +
        " " +
        original_due +
        " " +
        current_due).to_lower()

      if !all_tokens_match(hay, tokens) {
        continue
      }

      let mut score = 42
      if finding_code.to_lower() == kw_lower {
        score = 84
      } else if atitle.to_lower().contains(kw_lower) {
        score = 78
      } else if owner_name.to_lower().contains(kw_lower) ||
        finding_code.to_lower().contains(kw_lower) ||
        project_code.to_lower().contains(kw_lower) {
        score = 64
      }

      let due_label = if current_due != "" {
        if is_en { "Due \{current_due}" } else { "期限 \{current_due}" }
      } else {
        ""
      }
      let desc = truncate_plain(
        join_non_empty(
          [project_code, finding_code, owner_name, due_label, completion_note],
          " · ",
        ),
        160,
      )

      let tags : Array[Json] = [
        make_search_tag(if is_en { "Action" } else { "整改项" }, "info"),
        make_search_tag(if is_en { st_en } else { st_zh }, st_tone),
        if is_extended {
          make_search_tag(if is_en { "Extended" } else { "已延期" }, "warning")
        } else {
          make_search_tag(if is_en { type_en } else { type_zh }, "muted")
        },
      ]

      let open_q : Map[String, Json] = Map([])
      open_q["tab"] = Json::string("findings")
      open_q["project_id"] = Json::string(project_id)
      open_q["finding_id"] = Json::string(finding_id)
      open_q["action_id"] = Json::string(aid)
      let open_obj : Map[String, Json] = Map([])
      open_obj["key"] = Json::string("home")
      open_obj["query"] = Json::object(open_q)

      let entry_id = "action:\{aid}"
      let entry : Map[String, Json] = Map([])
      entry["id"] = Json::string(entry_id)
      entry["title"] = Json::string(atitle)
      entry["desc"] = Json::string(desc)
      entry["activity"] = Json::string(format_activity_ts(updated_at))
      entry["icon"] = Json::string("")
      entry["tags"] = Json::array(tags)
      entry["open"] = Json::object(open_obj)

      candidates.push({
        score,
        updated_at,
        id: entry_id,
        json: Json::object(entry),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(a_stmt)

  // 4. Audit Workpapers (审计底稿) — STRICTLY only for users with project/workpaper access
  if user.can_access_audit_workspace() && !visible_projects.is_empty() {
    let w_stmt = prepare_stmt(
      self.conn,
      "SELECT w.id, w.project_id, w.program_version_id, w.sample_id, COALESCE(si.source_key,''), w.ref_code, w.title, w.procedure_text, w.expected_result, w.execution_notes, w.conclusion, w.status, w.revision_no, w.performer_id, w.performer_name, w.reviewer_id, w.reviewer_name, w.review_note, w.locked_evidence_json, w.row_version, w.created_at, w.updated_at FROM workpapers w LEFT JOIN sample_items si ON si.id = w.sample_id WHERE w.workspace_id = ? ORDER BY w.updated_at DESC",
    )
    bind_str(w_stmt, 1, DEFAULT_WORKSPACE_ID)
    try {
      while w_stmt.step() {
        let w = scan_workpaper(w_stmt)
        let proj = match visible_projects.get(w.project_id) {
          Some(p) => p
          None => continue
        }

        let (st_zh, st_en, st_tone) = workpaper_status_meta(w.status)
        let (cn_zh, cn_en, cn_tone) = workpaper_conclusion_meta(w.conclusion)

        let hay = (w.ref_code +
          " " +
          w.title +
          " " +
          w.procedure_text +
          " " +
          w.expected_result +
          " " +
          w.execution_notes +
          " " +
          w.review_note +
          " " +
          w.performer_name +
          " " +
          w.reviewer_name +
          " " +
          w.sample_source_key +
          " " +
          proj.code +
          " " +
          proj.name +
          " " +
          w.status +
          " " +
          st_zh +
          " " +
          st_en +
          " " +
          w.conclusion +
          " " +
          cn_zh +
          " " +
          cn_en).to_lower()

        if !all_tokens_match(hay, tokens) {
          continue
        }

        let mut score = 40
        if w.ref_code.to_lower() == kw_lower ||
          (w.sample_source_key != "" &&
            w.sample_source_key.to_lower() == kw_lower) {
          score = 96
        } else if w.ref_code.to_lower().contains(kw_lower) ||
          (w.sample_source_key != "" &&
            w.sample_source_key.to_lower().contains(kw_lower)) {
          score = 84
        } else if w.title.to_lower().contains(kw_lower) {
          score = 74
        } else if w.execution_notes.to_lower().contains(kw_lower) ||
          w.performer_name.to_lower().contains(kw_lower) ||
          proj.code.to_lower().contains(kw_lower) {
          score = 60
        }

        let title = if w.title != "" {
          "\{w.ref_code} · \{w.title}"
        } else {
          w.ref_code
        }
        let summary_part = if w.execution_notes != "" {
          w.execution_notes
        } else {
          w.procedure_text
        }
        let desc = truncate_plain(
          join_non_empty(
            [proj.code, w.sample_source_key, w.performer_name, summary_part],
            " · ",
          ),
          160,
        )

        let tags : Array[Json] = [
          make_search_tag(if is_en { "Workpaper" } else { "审计底稿" }, "info"),
          make_search_tag(if is_en { st_en } else { st_zh }, st_tone),
          make_search_tag(if is_en { cn_en } else { cn_zh }, cn_tone),
        ]

        let open_q : Map[String, Json] = Map([])
        open_q["tab"] = Json::string("workpapers")
        open_q["project_id"] = Json::string(w.project_id)
        open_q["workpaper_id"] = Json::string(w.id)
        let open_obj : Map[String, Json] = Map([])
        open_obj["key"] = Json::string("home")
        open_obj["query"] = Json::object(open_q)

        let entry_id = "workpaper:\{w.id}"
        let entry : Map[String, Json] = Map([])
        entry["id"] = Json::string(entry_id)
        entry["title"] = Json::string(title)
        entry["desc"] = Json::string(desc)
        entry["activity"] = Json::string(format_activity_ts(w.updated_at))
        entry["icon"] = Json::string("")
        entry["tags"] = Json::array(tags)
        entry["open"] = Json::object(open_obj)

        candidates.push({
          score,
          updated_at: w.updated_at,
          id: entry_id,
          json: Json::object(entry),
        })
      }
    } catch {
      _ => ()
    }
    finish_stmt(w_stmt)
  }

  // Deterministic ranking: score DESC, updated_at DESC, id ASC
  candidates.sort_by(fn(a, b) {
    if a.score != b.score {
      b.score - a.score
    } else {
      let ts_cmp = b.updated_at.compare(a.updated_at)
      if ts_cmp != 0 {
        ts_cmp
      } else {
        a.id.compare(b.id)
      }
    }
  })

  let total = candidates.length()
  let entries : Array[Json] = []
  let end_idx = if offset + clamped_limit < total {
    offset + clamped_limit
  } else {
    total
  }
  if offset < total {
    for i = offset; i < end_idx; i = i + 1 {
      entries.push(candidates[i].json)
    }
  }
  let has_more = entries.length() > 0 && offset + clamped_limit < total

  let res : Map[String, Json] = Map([])
  res["entries"] = Json::array(entries)
  res["isPaginated"] = Json::boolean(has_more)
  res["cursor"] = if has_more {
    Json::string((offset + clamped_limit).to_string())
  } else {
    Json::null()
  }
  Json::object(res)
}
