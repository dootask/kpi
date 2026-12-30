///|
/// Core domain rules: SLA engine, status state machine, role resolution,
/// queue auto-assignment (round-robin / least-loaded), FAQ recommendation, CSV export.

///|
pub const SLA_WARNING_RATIO : Double = 0.2

///|
pub fn default_sla_policy(priority : String) -> SlaPolicy {
  match priority {
    "urgent" =>
      { priority: "urgent", first_response_minutes: 30, resolution_minutes: 240 }
    "high" =>
      { priority: "high", first_response_minutes: 60, resolution_minutes: 480 }
    "low" =>
      { priority: "low", first_response_minutes: 480, resolution_minutes: 4320 }
    _ =>
      {
        priority: "normal",
        first_response_minutes: 240,
        resolution_minutes: 1440,
      }
  }
}

///|
pub fn all_default_sla_policies() -> Array[SlaPolicy] {
  [
    default_sla_policy("urgent"),
    default_sla_policy("high"),
    default_sla_policy("normal"),
    default_sla_policy("low"),
  ]
}

///|
pub fn is_valid_status(status : String) -> Bool {
  match status {
    "open" | "in_progress" | "pending_customer" | "resolved" | "closed" => true
    _ => false
  }
}

///|
pub fn is_valid_priority(priority : String) -> Bool {
  match priority {
    "urgent" | "high" | "normal" | "low" => true
    _ => false
  }
}

///|
pub fn is_valid_assign_mode(mode : String) -> Bool {
  match mode {
    "manual" | "round_robin" | "least_loaded" => true
    _ => false
  }
}

///|
pub fn is_active_status(status : String) -> Bool {
  status == "open" || status == "in_progress" || status == "pending_customer"
}

///|
pub fn can_transition_status(from : String, to : String) -> Bool {
  if from == to {
    return true
  }
  match from {
    "open" =>
      to == "in_progress" ||
      to == "pending_customer" ||
      to == "resolved" ||
      to == "closed"
    "in_progress" =>
      to == "open" ||
      to == "pending_customer" ||
      to == "resolved" ||
      to == "closed"
    "pending_customer" =>
      to == "in_progress" ||
      to == "open" ||
      to == "resolved" ||
      to == "closed"
    "resolved" => to == "closed" || to == "in_progress" || to == "open"
    "closed" => to == "open" || to == "in_progress"
    _ => false
  }
}

///|
pub fn compute_sla_deadlines(
  created_at_iso : String,
  policy : SlaPolicy,
) -> (String, String) {
  let base_ms = @plugin_kit.parse_iso_to_ms(created_at_iso).unwrap_or(
    @plugin_kit.now_ms(),
  )
  let fr_due = @plugin_kit.format_iso_ms(
    base_ms + policy.first_response_minutes.to_int64() * 60_000L,
  )
  let res_due = @plugin_kit.format_iso_ms(
    base_ms + policy.resolution_minutes.to_int64() * 60_000L,
  )
  (fr_due, res_due)
}

///|
fn eval_single_metric(
  created_ms : Int64,
  due_ms : Int64,
  completed_ms : Int64?,
  now_ms : Int64,
  paused : Bool,
) -> String {
  if completed_ms is Some(done) {
    return if done <= due_ms { "met" } else { "breached" }
  }
  if paused {
    return if now_ms > due_ms { "breached" } else { "ok" }
  }
  let diff = due_ms - created_ms
  let total_ms = if diff < 60_000L { 60_000L } else { diff }
  let remaining_ms = due_ms - now_ms
  if remaining_ms <= 0L {
    return "breached"
  }
  if remaining_ms.to_double() <= total_ms.to_double() * SLA_WARNING_RATIO {
    return "warning"
  }
  "ok"
}

///|
pub fn evaluate_ticket_sla(
  status : String,
  created_at : String,
  first_response_due_at : String,
  first_responded_at : String?,
  resolution_due_at : String,
  resolved_at : String?,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> TicketSlaStatus {
  let created_ms = @plugin_kit.parse_iso_to_ms(created_at).unwrap_or(now_ms)
  let fr_due_ms = @plugin_kit.parse_iso_to_ms(first_response_due_at).unwrap_or(
    now_ms,
  )
  let fr_done_ms = match first_responded_at {
    Some(s) if s != "" => @plugin_kit.parse_iso_to_ms(s)
    _ => None
  }
  let res_due_ms = @plugin_kit.parse_iso_to_ms(resolution_due_at).unwrap_or(
    now_ms,
  )
  let res_done_ms = match resolved_at {
    Some(s) if s != "" => @plugin_kit.parse_iso_to_ms(s)
    _ => None
  }

  let is_closed_or_resolved = status == "resolved" || status == "closed"
  let is_paused = status == "pending_customer"

  let fr_completed = match fr_done_ms {
    Some(v) => Some(v)
    None =>
      if is_closed_or_resolved {
        Some(res_done_ms.unwrap_or(now_ms))
      } else {
        None
      }
  }
  let res_completed = match res_done_ms {
    Some(v) => Some(v)
    None => if is_closed_or_resolved { Some(now_ms) } else { None }
  }

  let first_response = eval_single_metric(
    created_ms,
    fr_due_ms,
    fr_completed,
    now_ms,
    is_paused,
  )
  let resolution = eval_single_metric(
    created_ms,
    res_due_ms,
    res_completed,
    now_ms,
    is_paused,
  )

  let overall = if is_closed_or_resolved {
    if first_response == "breached" || resolution == "breached" {
      "breached"
    } else {
      "met"
    }
  } else if first_response == "breached" || resolution == "breached" {
    "breached"
  } else if first_response == "warning" || resolution == "warning" {
    "warning"
  } else {
    "ok"
  }

  let (next_due_at, remaining_ms, active_metric) = if !is_closed_or_resolved {
    match first_responded_at {
      None =>
        (
          Some(first_response_due_at),
          Some(fr_due_ms - now_ms),
          Some("first_response"),
        )
      Some(s) if s == "" =>
        (
          Some(first_response_due_at),
          Some(fr_due_ms - now_ms),
          Some("first_response"),
        )
      Some(_) =>
        (
          Some(resolution_due_at),
          Some(res_due_ms - now_ms),
          Some("resolution"),
        )
    }
  } else {
    (None, None, None)
  }

  {
    first_response,
    resolution,
    overall,
    next_due_at,
    remaining_ms,
    active_metric,
  }
}

///|
pub fn format_duration_ms(ms : Int64) -> String {
  let abs_ms = if ms < 0L { -ms } else { ms }
  let rounded_min = (abs_ms + 30_000L) / 60_000L
  let total_min = if rounded_min < 1L { 1L } else { rounded_min }
  let days = total_min / 1440L
  let hours = (total_min % 1440L) / 60L
  let mins = total_min % 60L
  if days > 0L {
    if hours > 0L {
      "\{days}天\{hours}小时"
    } else {
      "\{days}天"
    }
  } else if hours > 0L {
    if mins > 0L {
      "\{hours}小时\{mins}分"
    } else {
      "\{hours}小时"
    }
  } else {
    "\{mins}分钟"
  }
}

///|
/// Resolve `(is_agent, is_admin)` matching 0.3.1 `auth.ts`:
/// - When `HELPDESK_AGENT_USER_IDS` is configured: `isAgent = configured.contains(userid)`, `isAdmin = isAgent || isSysAdmin`
/// - When empty: `isAgent = isSysAdmin`, `isAdmin = isSysAdmin`
pub fn resolve_roles(
  userid : Int32,
  identity : Array[String],
  configured_agents : Array[Int32],
) -> (Bool, Bool) {
  let mut is_sys_admin = false
  for role in identity {
    if role == "admin" {
      is_sys_admin = true
      break
    }
  }
  if configured_agents.length() > 0 {
    let mut is_agent = false
    for id in configured_agents {
      if id == userid {
        is_agent = true
        break
      }
    }
    (is_agent, is_agent || is_sys_admin)
  } else {
    (is_sys_admin, is_sys_admin)
  }
}

///|
pub fn can_user_view_ticket(user : AuthUser, ticket : Ticket) -> Bool {
  if user.is_agent {
    return true
  }
  match ticket.requester_id {
    Some(rid) => rid == user.userid
    None => false
  }
}

///|
pub fn priority_label_zh(priority : String) -> String {
  match priority {
    "urgent" => "P0 紧急"
    "high" => "P1 高"
    "normal" => "P2 中"
    "low" => "P3 低"
    _ => priority
  }
}

///|
pub fn assign_strategy_label_zh(strategy : String) -> String {
  match strategy {
    "round_robin" => "轮询分派"
    "least_loaded" => "最闲坐席优先"
    _ => strategy
  }
}

///|
/// Deduplicate, filter positive IDs, and sort ascending.
pub fn normalize_candidate_ids(ids : Array[Int32]) -> Array[Int32] {
  let seen : Map[Int32, Bool] = Map([])
  let out : Array[Int32] = []
  for id in ids {
    if id > 0 && !seen.contains(id) {
      seen[id] = true
      out.push(id)
    }
  }
  out.sort()
  out
}

///|
/// Pure Round-Robin picker: ascending candidates, wraps around after `last_assigned_user_id`.
pub fn pick_round_robin(
  candidates : Array[Int32],
  last_assigned_user_id : Int32?,
) -> Int32? {
  let sorted = normalize_candidate_ids(candidates)
  if sorted.is_empty() {
    return None
  }
  match last_assigned_user_id {
    None => Some(sorted[0])
    Some(last) => {
      let mut found_idx = -1
      for i in 0..<sorted.length() {
        if sorted[i] == last {
          found_idx = i
          break
        }
      }
      if found_idx < 0 {
        for id in sorted {
          if id > last {
            return Some(id)
          }
        }
        Some(sorted[0])
      } else {
        Some(sorted[(found_idx + 1) % sorted.length()])
      }
    }
  }
}

///|
/// Pure Least-Loaded picker: picks candidate with minimum active ticket count;
/// breaks ties deterministically with `pick_round_robin`.
pub fn pick_least_loaded(
  candidates : Array[Int32],
  load_counts : Map[Int32, Int32],
  last_assigned_user_id : Int32?,
) -> Int32? {
  let sorted = normalize_candidate_ids(candidates)
  if sorted.is_empty() {
    return None
  }
  let mut min_load : Int32 = 2_000_000_000
  for uid in sorted {
    let load = load_counts.get(uid).unwrap_or(0)
    if load < min_load {
      min_load = load
    }
  }
  let tied : Array[Int32] = []
  for uid in sorted {
    if load_counts.get(uid).unwrap_or(0) == min_load {
      tied.push(uid)
    }
  }
  if tied.length() == 1 {
    return Some(tied[0])
  }
  pick_round_robin(tied, last_assigned_user_id)
}

///|
fn is_ascii_alnum(code : Int) -> Bool {
  (code >= 48 && code <= 57) ||
  (code >= 65 && code <= 90) ||
  (code >= 97 && code <= 122)
}

///|
fn is_cjk(code : Int) -> Bool {
  code >= 0x4E00 && code <= 0x9FFF
}

///|
/// Lightweight Chinese 2-gram + Latin/digit word tokenizer for FAQ relevance scoring.
pub fn extract_faq_tokens(raw : String) -> Array[String] {
  let lower = raw.trim().to_owned().to_lower()
  if lower == "" {
    return []
  }
  let seen : Map[String, Bool] = Map([])
  let out : Array[String] = []
  let add_tok = (tok : String) => {
    if tok != "" && !seen.contains(tok) {
      seen[tok] = true
      out.push(tok)
    }
  }

  let chars : Array[Char] = []
  for ch in lower {
    chars.push(ch)
  }
  let n = chars.length()

  // Extract Latin/digit runs (>= 2 chars)
  let mut i = 0
  while i < n {
    if is_ascii_alnum(chars[i].to_int()) {
      let buf = StringBuilder()
      while i < n && is_ascii_alnum(chars[i].to_int()) {
        buf.write_char(chars[i])
        i += 1
      }
      let w = buf.to_string()
      if w.length() >= 2 {
        add_tok(w)
      }
    } else {
      i += 1
    }
  }

  // Extract CJK runs (>= 2 chars): full run (<= 6 chars) + 2-grams
  i = 0
  while i < n {
    if is_cjk(chars[i].to_int()) {
      let run : Array[Char] = []
      while i < n && is_cjk(chars[i].to_int()) {
        run.push(chars[i])
        i += 1
      }
      if run.length() >= 2 {
        if run.length() <= 6 {
          let fb = StringBuilder()
          for c in run {
            fb.write_char(c)
          }
          add_tok(fb.to_string())
        }
        for j in 0..<(run.length() - 1) {
          let bg = StringBuilder()
          bg.write_char(run[j])
          bg.write_char(run[j + 1])
          add_tok(bg.to_string())
        }
      }
    } else {
      i += 1
    }
  }

  out
}

///|
fn split_faq_keywords(raw : String) -> Array[String] {
  let out : Array[String] = []
  let buf = StringBuilder()
  for ch in raw {
    if ch == ',' ||
      ch == '，' ||
      ch == '、' ||
      ch == ' ' ||
      ch == '\t' ||
      ch == '\n' ||
      ch == '\r' {
      let s = buf.to_string().trim().to_owned()
      if s != "" {
        out.push(s)
      }
      buf.reset()
    } else {
      buf.write_char(ch)
    }
  }
  let tail = buf.to_string().trim().to_owned()
  if tail != "" {
    out.push(tail)
  }
  out
}

///|
/// Score and return top 3 published FAQs matching `query` (returns empty if `query` < 2 chars).
pub fn rank_public_faqs(
  candidates : Array[FaqArticle],
  query : String,
  queue_id : String?,
) -> Array[FaqArticle] {
  let trimmed = query.trim().to_owned()
  // Count Unicode scalar chars
  let mut char_count = 0
  for _ in trimmed {
    char_count += 1
  }
  if char_count < 2 {
    return []
  }
  let lower_query = trimmed.to_lower()
  let tokens = extract_faq_tokens(trimmed)
  if tokens.is_empty() {
    return []
  }

  let scored : Array[(FaqArticle, Int32)] = []
  for faq in candidates {
    if !faq.published {
      continue
    }
    let title_lower = faq.title.to_lower()
    let kw_lower = faq.keywords.to_lower()
    let content_lower = faq.content.to_lower()
    let kw_list = split_faq_keywords(kw_lower)

    let mut score : Int32 = 0
    if title_lower.contains(lower_query) {
      score += 12
    }
    let mut kw_hit = false
    for k in kw_list {
      if k == lower_query || lower_query.contains(k) {
        kw_hit = true
        break
      }
    }
    if kw_hit {
      score += 10
    }
    for tok in tokens {
      if title_lower.contains(tok) {
        score += 6
      }
      if kw_lower.contains(tok) {
        score += 4
      }
      if content_lower.contains(tok) {
        score += 1
      }
    }
    if score > 0 {
      if queue_id is Some(qid) && qid != "" && faq.queue_id == Some(qid) {
        score += 2
      }
      scored.push((faq, score))
    }
  }

  scored.sort_by((a, b) => {
    if b.1 != a.1 {
      b.1.compare(a.1)
    } else {
      b.0.helpful_count.compare(a.0.helpful_count)
    }
  })

  let out : Array[FaqArticle] = []
  let limit = if scored.length() < 3 { scored.length() } else { 3 }
  for i in 0..<limit {
    out.push(scored[i].0)
  }
  out
}

///|
/// Basic email validation matching `/^[^\s@]+@[^\s@]+\.[^\s@]+$/`.
pub fn is_valid_email(raw : String) -> Bool {
  let s = raw.trim().to_owned()
  if s.length() < 5 || s.contains(" ") || s.contains("\t") || s.contains("\n") {
    return false
  }
  let mut at_idx = -1
  let mut at_count = 0
  for i in 0..<s.length() {
    if s[i] == '@' {
      at_idx = i
      at_count += 1
    }
  }
  if at_count != 1 || at_idx <= 0 || at_idx >= s.length() - 3 {
    return false
  }
  let domain = s[at_idx + 1:].to_owned()
  match domain.find(".") {
    Some(dot) => dot > 0 && dot < domain.length() - 1
    None => false
  }
}

///|
/// Strict upload ID validation: `^upl_[a-f0-9]{20}$`.
pub fn is_valid_upload_id(id : String) -> Bool {
  if id.length() != 24 || !id.has_prefix("upl_") {
    return false
  }
  for i in 4..<24 {
    let c = id[i].to_int()
    let ok = (c >= 48 && c <= 57) || (c >= 97 && c <= 102)
    if !ok {
      return false
    }
  }
  true
}

///|
pub fn normalize_avatar(raw : String, dootask_server : String) -> String {
  let mut s = raw.trim().to_owned()
  if s == "" {
    return ""
  }
  if s.has_prefix("{{RemoteURL}}/") {
    s = "/" + s[14:].to_owned()
  } else if s.has_prefix("{{RemoteURL}}") {
    s = "/" + s[13:].to_owned()
  }
  let mut origin = dootask_server.trim().to_owned()
  while origin.length() > 1 && origin[origin.length() - 1] == '/' {
    origin = origin[:origin.length() - 1].to_owned()
  }
  if origin != "" && s.has_prefix(origin) {
    s = s[origin.length():].to_owned()
  }
  let lower = s.to_lower()
  for prefix in ["http://nginx", "https://nginx", "http://localhost", "https://localhost", "http://127.0.0.1", "https://127.0.0.1"] {
    if lower.has_prefix(prefix) {
      let rest = s[prefix.length():].to_owned()
      if rest == "" || rest.has_prefix("/") {
        s = rest
        break
      } else if rest.has_prefix(":") {
        match rest.find("/") {
          Some(slash) => s = rest[slash:].to_owned()
          None => s = ""
        }
        break
      }
    }
  }
  s
}

///|
pub fn build_tickets_csv(tickets : Array[Ticket]) -> String {
  let headers = [
    "工单号",
    "标题",
    "状态",
    "优先级",
    "分类队列",
    "来源",
    "提交人",
    "提交人邮箱",
    "处理坐席",
    "SLA状态",
    "首次响应时间",
    "解决时间",
    "满意度评分",
    "创建时间",
  ]
  let lines : Array[String] = ["\u{FEFF}" + headers.join(",")]
  for t in tickets {
    let cols = [
      t.ticket_no,
      t.title,
      t.status,
      t.priority,
      t.queue_name,
      t.source,
      t.requester_name,
      t.requester_email,
      if t.assignee_name == "" { "未分配" } else { t.assignee_name },
      t.sla_status.overall,
      t.first_responded_at.unwrap_or(""),
      t.resolved_at.unwrap_or(""),
      match t.csat_score {
        Some(sc) => sc.to_string()
        None => ""
      },
      t.created_at,
    ]
    lines.push(cols.map(c => @plugin_kit.csv_escape(c)).join(","))
  }
  lines.join("\n")
}

///|
pub fn is_raster_image_ext(ext : String) -> Bool {
  match ext.to_lower() {
    ".png" | ".jpg" | ".jpeg" | ".webp" | ".gif" => true
    _ => false
  }
}

///|
pub fn is_raster_image_mime(mime : String) -> Bool {
  match mime.to_lower() {
    "image/png" | "image/jpeg" | "image/jpg" | "image/webp" | "image/gif" =>
      true
    _ => false
  }
}
