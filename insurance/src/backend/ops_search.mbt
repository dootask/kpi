///|
/// Federated unified search (`GET /api/unified-search`) for Insurance Claims (contract §1.5).
/// Searches claims and policies with strict RBAC visibility & independent privacy isolation:
/// - Non-privileged users only see claims they own/created and policies they created/verified
///   or associated with their own claims.
/// - Sensitive injury summaries and beneficiary fields are NEVER searched or returned unless
///   `user.has_privacy_access && !user.is_ai` (admin role alone does NOT grant privacy access).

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
fn coverage_type_labels(cov_type : String) -> (String, String) {
  match cov_type.trim().to_owned().to_lower() {
    "property" => ("财产险", "Property")
    "vehicle" => ("车辆险", "Vehicle")
    "employer_liability" => ("雇主责任险", "Employer Liability")
    "liability" => ("责任险", "Liability")
    "cargo" => ("货运险", "Cargo")
    "engineering" => ("工程险", "Engineering")
    "health" | "group_medical" => ("团体医疗险", "Group Health")
    "accident" | "group_accident" => ("团体意外险", "Group Accident")
    other => (other, other)
  }
}

///|
fn claim_status_meta(
  status : String,
  closure_type : String,
) -> (String, String, String) {
  if status == "closed" {
    match closure_type {
      "settled" => ("赔付结案", "Settled", "success")
      "denied" => ("拒赔结案", "Denied", "danger")
      "withdrawn" => ("撤案结案", "Withdrawn", "muted")
      _ => ("已结案", "Closed", "success")
    }
  } else {
    match status {
      "draft" => ("草稿", "Draft", "muted")
      "reported" => ("已报案", "Reported", "info")
      "collecting" => ("材料收集中", "Collecting", "info")
      "submitted" => ("已递交", "Submitted", "info")
      "supplementing" => ("补件中", "Supplementing", "warning")
      "assessing" => ("核赔中", "Assessing", "warning")
      "offered" => ("待确认方案", "Offered", "warning")
      "accepted" => ("已接受方案", "Accepted", "info")
      "paying" => ("待到账", "Paying", "warning")
      "settled" => ("已赔付", "Settled", "success")
      "disputed" => ("争议复议", "Disputed", "danger")
      "denied" => ("已拒赔", "Denied", "danger")
      "withdrawn" => ("已撤案", "Withdrawn", "muted")
      "reopened" => ("已复开", "Reopened", "warning")
      other => (other, other, "muted")
    }
  }
}

///|
fn policy_status_meta(status : String) -> (String, String, String) {
  match status {
    "active" => ("保障中", "Active", "success")
    "verified" => ("已核对", "Verified", "success")
    "draft" => ("草稿待核", "Draft", "warning")
    "expired" => ("已届满", "Expired", "muted")
    "cancelled" => ("已退保", "Cancelled", "danger")
    other => (other, other, "muted")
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
/// Unified federated search across claims and policies with strict RBAC & privacy filtering.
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

  if clean_term == "" {
    let empty : Map[String, Json] = Map([])
    empty["entries"] = Json::array([])
    empty["isPaginated"] = Json::boolean(false)
    empty["cursor"] = Json::null()
    return Json::object(empty)
  }

  let tokens = split_search_tokens(clean_term)
  let kw_lower = clean_term.to_lower()
  let is_privileged = user.is_admin ||
    user.is_handler ||
    user.is_reviewer ||
    user.is_finance ||
    user.has_privacy_access
  // C2/C7/IN-07: Admin role alone NEVER grants privacy access; AI callers NEVER see privacy fields.
  let can_privacy = user.has_privacy_access && !user.is_ai

  let candidates : Array[UnifiedSearchCandidate] = []
  let visible_policy_ids : Map[String, Bool] = Map([])

  // 1. Search Claims (理赔单号、报案人/经办人、关联保单号、出险原因/摘要、险种、状态)
  let c_stmt = prepare_stmt(
    self.conn,
    "SELECT c.id, c.claim_code, c.external_case_no, c.insurer, c.owner_id, c.owner_name, c.created_by, c.created_by_name, c.status, c.closure_type, c.updated_at, i.code, i.title, i.cause_summary, i.subject_ref, i.location_redacted, i.created_by, i.injury_summary_sensitive, cv.coverage_type, cv.coverage_name, p.id, p.policy_code, p.policy_name FROM claims c JOIN incidents i ON i.id = c.incident_id JOIN coverages cv ON cv.id = c.coverage_id JOIN policy_terms p ON p.id = cv.policy_term_id WHERE c.workspace_id = ?1 AND c.domain_id = ?2 ORDER BY c.updated_at DESC",
  )
  bind_str(c_stmt, 1, DEFAULT_WORKSPACE)
  bind_str(c_stmt, 2, DEFAULT_DOMAIN)
  while step_row(c_stmt) {
    let cid = col_str(c_stmt, 0)
    let claim_code = col_str(c_stmt, 1)
    let ext_no = col_str(c_stmt, 2)
    let insurer = col_str(c_stmt, 3)
    let owner_id = col_int(c_stmt, 4)
    let owner_name = col_str(c_stmt, 5)
    let claim_created_by = col_int(c_stmt, 6)
    let claim_created_by_name = col_str(c_stmt, 7)
    let cstatus = col_str(c_stmt, 8)
    let closure_type = col_str(c_stmt, 9)
    let updated_at = col_str(c_stmt, 10)
    let inc_code = col_str(c_stmt, 11)
    let inc_title = col_str(c_stmt, 12)
    let cause_summary = col_str(c_stmt, 13)
    let subject_ref = col_str(c_stmt, 14)
    let location_redacted = col_str(c_stmt, 15)
    let inc_created_by = col_int(c_stmt, 16)
    let injury_sensitive = col_str(c_stmt, 17)
    let cov_type = col_str(c_stmt, 18)
    let cov_name = col_str(c_stmt, 19)
    let pid = col_str(c_stmt, 20)
    let policy_code = col_str(c_stmt, 21)
    let policy_name = col_str(c_stmt, 22)

    if !is_privileged &&
      owner_id != user.userid &&
      claim_created_by != user.userid &&
      inc_created_by != user.userid {
      continue
    }
    visible_policy_ids[pid] = true

    let (st_zh, st_en, st_tone) = claim_status_meta(cstatus, closure_type)
    let (cov_zh, cov_en) = coverage_type_labels(cov_type)

    let hay_base = (claim_code +
      " " +
      ext_no +
      " " +
      inc_code +
      " " +
      inc_title +
      " " +
      owner_name +
      " " +
      claim_created_by_name +
      " " +
      policy_code +
      " " +
      policy_name +
      " " +
      insurer +
      " " +
      cov_type +
      " " +
      cov_name +
      " " +
      cov_zh +
      " " +
      cov_en +
      " " +
      cause_summary +
      " " +
      subject_ref +
      " " +
      location_redacted +
      " " +
      cstatus +
      " " +
      st_zh +
      " " +
      st_en).to_lower()
    let hay = if can_privacy && injury_sensitive != "" {
      hay_base + " " + injury_sensitive.to_lower()
    } else {
      hay_base
    }

    if !all_tokens_match(hay, tokens) {
      continue
    }

    let mut score = 40
    if claim_code.to_lower() == kw_lower ||
      ext_no.to_lower() == kw_lower ||
      inc_code.to_lower() == kw_lower {
      score = 100
    } else if claim_code.to_lower().contains(kw_lower) ||
      inc_code.to_lower().contains(kw_lower) ||
      ext_no.to_lower().contains(kw_lower) {
      score = 85
    } else if inc_title.to_lower().contains(kw_lower) {
      score = 75
    } else if policy_code.to_lower().contains(kw_lower) ||
      owner_name.to_lower().contains(kw_lower) {
      score = 65
    }

    let title = if inc_title != "" {
      "\{claim_code} · \{inc_title}"
    } else {
      claim_code
    }
    let summary_part = if cause_summary != "" {
      cause_summary
    } else if subject_ref != "" {
      subject_ref
    } else {
      cov_name
    }
    let desc_raw = join_non_empty(
      [policy_code, insurer, owner_name, summary_part],
      " · ",
    )
    let desc = truncate_plain(desc_raw, 160)

    let tags : Array[Json] = []
    tags.push(make_search_tag(if is_en { "Claim" } else { "理赔" }, "info"))
    tags.push(make_search_tag(if is_en { st_en } else { st_zh }, st_tone))
    let cov_label = if is_en { cov_en } else { cov_zh }
    if cov_label != "" {
      tags.push(make_search_tag(cov_label, "muted"))
    }

    let open_q : Map[String, Json] = Map([])
    open_q["tab"] = Json::string("claims")
    open_q["claim_id"] = Json::string(cid)
    let open_obj : Map[String, Json] = Map([])
    open_obj["key"] = Json::string("home")
    open_obj["query"] = Json::object(open_q)

    let entry_id = "claim:\{cid}"
    let entry : Map[String, Json] = Map([])
    entry["id"] = Json::string(entry_id)
    entry["title"] = Json::string(title)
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
  c_stmt.finalize() catch { _ => () }

  // 2. Preload coverages per policy_term_id (single query, no N+1)
  let cov_by_policy : Map[String, Array[(String, String)]] = Map([])
  let cv_stmt = prepare_stmt(
    self.conn,
    "SELECT policy_term_id, coverage_type, coverage_name FROM coverages WHERE workspace_id = ?1 AND domain_id = ?2 ORDER BY created_at ASC",
  )
  bind_str(cv_stmt, 1, DEFAULT_WORKSPACE)
  bind_str(cv_stmt, 2, DEFAULT_DOMAIN)
  while step_row(cv_stmt) {
    let pid = col_str(cv_stmt, 0)
    let ct = col_str(cv_stmt, 1)
    let cn = col_str(cv_stmt, 2)
    match cov_by_policy.get(pid) {
      Some(arr) => arr.push((ct, cn))
      None => cov_by_policy[pid] = [(ct, cn)]
    }
  }
  cv_stmt.finalize() catch { _ => () }

  // 3. Search Policies (保单号、保单名称、保险公司、险种、被保险人/标的)
  let p_stmt = prepare_stmt(
    self.conn,
    "SELECT id, policy_code, term_no, policy_name, insurer, broker, insured_ref, subject_summary, beneficiary_sensitive, status, created_by, verified_by, updated_at FROM policy_terms WHERE workspace_id = ?1 AND domain_id = ?2 ORDER BY updated_at DESC",
  )
  bind_str(p_stmt, 1, DEFAULT_WORKSPACE)
  bind_str(p_stmt, 2, DEFAULT_DOMAIN)
  while step_row(p_stmt) {
    let pid = col_str(p_stmt, 0)
    let policy_code = col_str(p_stmt, 1)
    let term_no = col_int(p_stmt, 2)
    let policy_name = col_str(p_stmt, 3)
    let insurer = col_str(p_stmt, 4)
    let broker = col_str(p_stmt, 5)
    let insured_ref = col_str(p_stmt, 6)
    let subject_summary = col_str(p_stmt, 7)
    let beneficiary_sensitive = col_str(p_stmt, 8)
    let pstatus = col_str(p_stmt, 9)
    let created_by = col_int(p_stmt, 10)
    let verified_by = col_int(p_stmt, 11)
    let updated_at = col_str(p_stmt, 12)

    if !is_privileged &&
      created_by != user.userid &&
      verified_by != user.userid &&
      !visible_policy_ids.contains(pid) {
      continue
    }

    let (st_zh, st_en, st_tone) = policy_status_meta(pstatus)
    let covs = cov_by_policy.get(pid).unwrap_or([])
    let cov_buf = StringBuilder()
    let mut primary_cov_type = ""
    let mut primary_cov_name = ""
    for item in covs {
      let (ct, cn) = item
      if primary_cov_type == "" {
        primary_cov_type = ct
        primary_cov_name = cn
      }
      let (czh, cen) = coverage_type_labels(ct)
      cov_buf.write_string(" ")
      cov_buf.write_string(ct)
      cov_buf.write_string(" ")
      cov_buf.write_string(cn)
      cov_buf.write_string(" ")
      cov_buf.write_string(czh)
      cov_buf.write_string(" ")
      cov_buf.write_string(cen)
    }

    let hay_base = (policy_code +
      " " +
      policy_name +
      " " +
      insurer +
      " " +
      broker +
      " " +
      insured_ref +
      " " +
      subject_summary +
      " " +
      pstatus +
      " " +
      st_zh +
      " " +
      st_en +
      cov_buf.to_string()).to_lower()
    let hay = if can_privacy && beneficiary_sensitive != "" {
      hay_base + " " + beneficiary_sensitive.to_lower()
    } else {
      hay_base
    }

    if !all_tokens_match(hay, tokens) {
      continue
    }

    let mut score = 40
    if policy_code.to_lower() == kw_lower {
      score = 100
    } else if policy_code.to_lower().contains(kw_lower) {
      score = 85
    } else if policy_name.to_lower().contains(kw_lower) {
      score = 75
    } else if insurer.to_lower().contains(kw_lower) ||
      insured_ref.to_lower().contains(kw_lower) {
      score = 65
    }

    let code_label = if term_no > 1 {
      "\{policy_code} #\{term_no}"
    } else {
      policy_code
    }
    let title = if policy_name != "" && policy_name != policy_code {
      "\{code_label} · \{policy_name}"
    } else {
      code_label
    }
    let summary_part = if subject_summary != "" {
      subject_summary
    } else {
      primary_cov_name
    }
    let desc_raw = join_non_empty([insurer, insured_ref, summary_part], " · ")
    let desc = truncate_plain(desc_raw, 160)

    let tags : Array[Json] = []
    tags.push(make_search_tag(if is_en { "Policy" } else { "保单" }, "info"))
    tags.push(make_search_tag(if is_en { st_en } else { st_zh }, st_tone))
    if primary_cov_type != "" {
      let (czh, cen) = coverage_type_labels(primary_cov_type)
      let cov_label = if is_en { cen } else { czh }
      if cov_label != "" {
        tags.push(make_search_tag(cov_label, "muted"))
      }
    }

    let open_q : Map[String, Json] = Map([])
    open_q["tab"] = Json::string("policies")
    open_q["policy_id"] = Json::string(pid)
    let open_obj : Map[String, Json] = Map([])
    open_obj["key"] = Json::string("home")
    open_obj["query"] = Json::object(open_q)

    let entry_id = "policy:\{pid}"
    let entry : Map[String, Json] = Map([])
    entry["id"] = Json::string(entry_id)
    entry["title"] = Json::string(title)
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
  p_stmt.finalize() catch { _ => () }

  // Sort by score DESC, updated_at DESC, id ASC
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
