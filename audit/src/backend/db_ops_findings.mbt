///|
/// Core business operations (Part 2):
/// Findings, Auditee Responses, Remediation Actions, Extensions, Verifications,
/// Risk Acceptances, Reopens, Reports, Close/Abort gates, Metrics, CSV Import/Export,
/// Files, Templates, Handover, and Backup/Restore Integrity Verification.

///|
fn scan_finding(stmt : @sqlite3.Statement) -> FindingRecord {
  {
    id: col_str(stmt, 0),
    project_id: col_str(stmt, 1),
    project_code: col_str(stmt, 2),
    project_name: col_str(stmt, 3),
    workpaper_id: col_str(stmt, 4),
    sample_id: col_str(stmt, 5),
    sample_source_key: col_str(stmt, 6),
    code: col_str(stmt, 7),
    title: col_str(stmt, 8),
    facts: col_str(stmt, 9),
    criteria: col_str(stmt, 10),
    impact: col_str(stmt, 11),
    recommendation: col_str(stmt, 12),
    severity: col_str(stmt, 13),
    fact_status: col_str(stmt, 14),
    status: col_str(stmt, 15),
    auditee_id: col_int(stmt, 16),
    auditee_name: col_str(stmt, 17),
    risk_accepted: col_bool(stmt, 18),
    risk_acceptance_id: col_str(stmt, 19),
    closed_at: col_str(stmt, 20),
    reopen_count: col_int(stmt, 21),
    row_version: col_int(stmt, 22),
    created_at: col_str(stmt, 23),
    updated_at: col_str(stmt, 24),
  }
}

///|
pub fn Store::list_finding_responses(
  self : Store,
  finding_id : String,
) -> Array[FindingResponseRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, finding_id, author_id, author_name, kind, text, revision_no, created_at FROM finding_responses WHERE finding_id = ? ORDER BY revision_no ASC",
  ) catch {
    _ => return []
  }
  bind_str(stmt, 1, finding_id)
  let out : Array[FindingResponseRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        finding_id: col_str(stmt, 1),
        author_id: col_int(stmt, 2),
        author_name: col_str(stmt, 3),
        kind: col_str(stmt, 4),
        text: col_str(stmt, 5),
        revision_no: col_int(stmt, 6),
        created_at: col_str(stmt, 7),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_action_extensions(
  self : Store,
  action_id : String,
) -> Array[ActionExtensionRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, action_id, previous_due, new_due, reason, approved_by, approved_by_name, created_at FROM action_extensions WHERE action_id = ? ORDER BY created_at ASC",
  ) catch {
    _ => return []
  }
  bind_str(stmt, 1, action_id)
  let out : Array[ActionExtensionRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        action_id: col_str(stmt, 1),
        previous_due: col_str(stmt, 2),
        new_due: col_str(stmt, 3),
        reason: col_str(stmt, 4),
        approved_by: col_int(stmt, 5),
        approved_by_name: col_str(stmt, 6),
        created_at: col_str(stmt, 7),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_action_verifications(
  self : Store,
  action_id : String,
) -> Array[VerificationRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, action_id, verifier_id, verifier_name, result, note, evidence_id, created_at FROM verifications WHERE action_id = ? ORDER BY created_at DESC",
  ) catch {
    _ => return []
  }
  bind_str(stmt, 1, action_id)
  let out : Array[VerificationRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        action_id: col_str(stmt, 1),
        verifier_id: col_int(stmt, 2),
        verifier_name: col_str(stmt, 3),
        result: col_str(stmt, 4),
        note: col_str(stmt, 5),
        evidence_id: col_str(stmt, 6),
        created_at: col_str(stmt, 7),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_actions_for_finding(
  self : Store,
  finding_id : String,
) -> Array[ActionRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, finding_id, project_id, title, action_type, owner_id, owner_name, original_due, current_due, status, completion_note, evidence_file_id, submitted_at, verified_at, verified_by, row_version, created_at, updated_at FROM actions WHERE finding_id = ? ORDER BY original_due ASC, created_at ASC",
  ) catch {
    _ => return []
  }
  bind_str(stmt, 1, finding_id)
  let out : Array[ActionRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        finding_id: col_str(stmt, 1),
        project_id: col_str(stmt, 2),
        title: col_str(stmt, 3),
        action_type: col_str(stmt, 4),
        owner_id: col_int(stmt, 5),
        owner_name: col_str(stmt, 6),
        original_due: col_str(stmt, 7),
        current_due: col_str(stmt, 8),
        status: col_str(stmt, 9),
        completion_note: col_str(stmt, 10),
        evidence_file_id: col_str(stmt, 11),
        submitted_at: col_str(stmt, 12),
        verified_at: col_str(stmt, 13),
        verified_by: col_int(stmt, 14),
        row_version: col_int(stmt, 15),
        created_at: col_str(stmt, 16),
        updated_at: col_str(stmt, 17),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_finding_reopens(
  self : Store,
  finding_id : String,
) -> Array[FindingReopenRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, finding_id, reason, evidence_id, actor_id, actor_name, prior_conclusion, created_at FROM finding_reopens WHERE finding_id = ? ORDER BY created_at DESC",
  ) catch {
    _ => return []
  }
  bind_str(stmt, 1, finding_id)
  let out : Array[FindingReopenRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        finding_id: col_str(stmt, 1),
        reason: col_str(stmt, 2),
        evidence_id: col_str(stmt, 3),
        actor_id: col_int(stmt, 4),
        actor_name: col_str(stmt, 5),
        prior_conclusion: col_str(stmt, 6),
        created_at: col_str(stmt, 7),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::get_active_risk_acceptance(
  self : Store,
  finding_id : String,
) -> RiskAcceptanceRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, finding_id, approver_id, approver_name, reason, expires_on, status, created_at FROM risk_acceptances WHERE finding_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, finding_id)
  let mut res : RiskAcceptanceRecord? = None
  try {
    if stmt.step() {
      res = Some({
        id: col_str(stmt, 0),
        finding_id: col_str(stmt, 1),
        approver_id: col_int(stmt, 2),
        approver_name: col_str(stmt, 3),
        reason: col_str(stmt, 4),
        expires_on: col_str(stmt, 5),
        status: col_str(stmt, 6),
        created_at: col_str(stmt, 7),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  res
}

///|
pub fn Store::can_user_view_finding(
  self : Store,
  f : FindingRecord,
  dom : String,
  user : AuthUser,
) -> Bool {
  if !user.active {
    return false
  }
  if user.can_access_audit_workspace() {
    if user.domain_id == "*" || user.domain_id == "internal_audit" ||
      user.domain_id == "" || user.domain_id == dom {
      return true
    }
    return false
  }
  // Auditee isolation (AU-02): NEVER see draft findings; only see issued/fact_check/remediating/verification/closed/reopened assigned to them
  if f.status == "draft" {
    return false
  }
  if f.auditee_id == user.userid {
    return true
  }
  // Or owns an action on this finding
  let acts = self.list_actions_for_finding(f.id)
  for a in acts {
    if a.owner_id == user.userid {
      return true
    }
  }
  false
}

///|
pub fn Store::finding_to_full_json(
  self : Store,
  f : FindingRecord,
  user : AuthUser,
) -> Json {
  let responses = self.list_finding_responses(f.id)
  let acts = self.list_actions_for_finding(f.id)
  let reopens = self.list_finding_reopens(f.id)
  let ra = self.get_active_risk_acceptance(f.id)
  let allowed : Array[String] = []
  if user.can_lead_project() {
    if f.status == "draft" || f.status == "fact_check" {
      allowed.push("issue")
    }
    if f.status == "draft" {
      allowed.push("delete_draft")
    }
    if f.status != "closed" {
      allowed.push("assign_action")
    }
    if f.status == "closed" {
      allowed.push("reopen")
    }
  }
  if user.can_accept_risk() && f.status != "closed" && f.status != "draft" {
    allowed.push("accept_risk")
  }
  if f.status != "draft" && (f.auditee_id == user.userid || user.is_auditee) {
    allowed.push("respond")
  }
  let m : Map[String, Json] = Map([])
  match f.to_json(responses=responses, reopens=reopens, risk_acceptance=ra, allowed_actions=allowed) {
    Object(base) => {
      for k, v in base {
        m[k] = v
      }
    }
    _ => ()
  }
  let act_jsons = acts.map(fn(a) {
    a.to_json(
      extensions=self.list_action_extensions(a.id),
      verifications=self.list_action_verifications(a.id),
    )
  })
  m["actions"] = Json::array(act_jsons)
  Json::object(m)
}

///|
pub fn Store::list_findings(
  self : Store,
  user : AuthUser,
  project_id~ : String = "",
  severity~ : String = "",
  status~ : String = "",
  owner_id~ : Int32 = 0,
  overdue_only~ : Bool = false,
  keyword~ : String = "",
) -> Array[FindingRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT f.id, f.project_id, p.code, p.name, f.workpaper_id, f.sample_id, COALESCE(si.source_key,''), f.code, f.title, f.facts, f.criteria, f.impact, f.recommendation, f.severity, f.fact_status, f.status, f.auditee_id, f.auditee_name, f.risk_accepted, f.risk_acceptance_id, f.closed_at, f.reopen_count, f.row_version, f.created_at, f.updated_at, p.domain_id FROM findings f JOIN audit_projects p ON p.id = f.project_id LEFT JOIN sample_items si ON si.id = f.sample_id ORDER BY f.created_at DESC",
  ) catch {
    _ => return []
  }
  let kw = keyword.trim().to_owned().to_lower()
  let today = date_prefix(@plugin_kit.now_iso())
  let out : Array[FindingRecord] = []
  try {
    while stmt.step() {
      let rec = scan_finding(stmt)
      let dom = col_str(stmt, 25)
      if !self.can_user_view_finding(rec, dom, user) {
        continue
      }
      if project_id != "" && rec.project_id != project_id {
        continue
      }
      if severity != "" && severity != "all" && rec.severity != severity {
        continue
      }
      if status != "" && status != "all" && rec.status != status {
        continue
      }
      if owner_id > 0 {
        let mut match_owner = rec.auditee_id == owner_id
        if !match_owner {
          for a in self.list_actions_for_finding(rec.id) {
            if a.owner_id == owner_id {
              match_owner = true
              break
            }
          }
        }
        if !match_owner {
          continue
        }
      }
      if overdue_only {
        let mut has_overdue = false
        for a in self.list_actions_for_finding(rec.id) {
          if a.status != "verified" && a.status != "cancelled" && a.original_due < today {
            has_overdue = true
            break
          }
        }
        if !has_overdue {
          continue
        }
      }
      if kw != "" {
        let hay = "\{rec.code} \{rec.title} \{rec.facts} \{rec.auditee_name} \{rec.sample_source_key}".to_lower()
        if !hay.contains(kw) {
          continue
        }
      }
      out.push(rec)
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::get_finding_raw(
  self : Store,
  finding_id : String,
) -> (FindingRecord, String)? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT f.id, f.project_id, p.code, p.name, f.workpaper_id, f.sample_id, COALESCE(si.source_key,''), f.code, f.title, f.facts, f.criteria, f.impact, f.recommendation, f.severity, f.fact_status, f.status, f.auditee_id, f.auditee_name, f.risk_accepted, f.risk_acceptance_id, f.closed_at, f.reopen_count, f.row_version, f.created_at, f.updated_at, p.domain_id FROM findings f JOIN audit_projects p ON p.id = f.project_id LEFT JOIN sample_items si ON si.id = f.sample_id WHERE f.id = ?",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, finding_id)
  let mut res : (FindingRecord, String)? = None
  try {
    if stmt.step() {
      res = Some((scan_finding(stmt), col_str(stmt, 25)))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  res
}

///|
pub fn Store::create_finding_draft(
  self : Store,
  project_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> FindingRecord raise @plugin_kit.ApiFail {
  let p = self.get_project_for_user(project_id, actor)
  if !actor.can_perform_workpaper() {
    raise @plugin_kit.Forbidden("无权起草审计发现")
  }
  let title = json_str(body, "title", "").trim().to_owned()
  let facts = json_str(body, "facts", "").trim().to_owned()
  if title == "" || facts == "" {
    raise @plugin_kit.BadRequest("FIELDS_REQUIRED", "发现标题与事实描述不能为空")
  }
  let severity = {
    let s = json_str(body, "severity", "medium")
    if s == "low" || s == "medium" || s == "high" || s == "critical" {
      s
    } else {
      "medium"
    }
  }
  let cnt = scalar_i64(
    self.conn,
    "SELECT COUNT(*) FROM findings WHERE project_id = '\{project_id}'",
  )
  let code = {
    let c = json_str(body, "code", "").trim().to_owned()
    if c == "" { "FD-\{p.code}-0\{cnt + 1L}" } else { c }
  }
  let workpaper_id = json_str(body, "workpaperId", "")
  let sample_id = json_str(body, "sampleId", "")
  let criteria = json_str(body, "criteria", "")
  let impact = json_str(body, "impact", "")
  let recommendation = json_str(body, "recommendation", "")
  let auditee_id = json_int(body, "auditeeId", 0)
  let auditee_name = json_str(body, "auditeeName", "")
  let status = {
    let st = json_str(body, "status", "draft")
    if st == "fact_check" { "fact_check" } else { "draft" }
  }
  let id = self.next_id("fd")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO findings (id, workspace_id, domain_id, project_id, workpaper_id, sample_id, code, title, facts, criteria, impact, recommendation, severity, fact_status, status, auditee_id, auditee_name, risk_accepted, risk_acceptance_id, closed_at, reopen_count, created_by, row_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, 0, '', '', 0, ?, 1, ?, ?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, p.domain_id)
  bind_str(stmt, 4, project_id)
  bind_str(stmt, 5, workpaper_id)
  bind_str(stmt, 6, sample_id)
  bind_str(stmt, 7, code)
  bind_str(stmt, 8, title)
  bind_str(stmt, 9, facts)
  bind_str(stmt, 10, criteria)
  bind_str(stmt, 11, impact)
  bind_str(stmt, 12, recommendation)
  bind_str(stmt, 13, severity)
  bind_str(stmt, 14, status)
  bind_int(stmt, 15, auditee_id)
  bind_str(stmt, 16, auditee_name)
  bind_int(stmt, 17, actor.userid)
  bind_str(stmt, 18, now)
  bind_str(stmt, 19, now)
  step_and_finalize(stmt)
  self.record_audit_event(
    p.domain_id,
    "finding",
    id,
    actor.userid,
    actor.nickname,
    "finding.create_draft",
    after_json="{\"code\":\"\{code}\",\"severity\":\"\{severity}\",\"status\":\"\{status}\"}",
  )
  self.get_finding_raw(id).unwrap().0
}

///|
/// Auditee response (fact confirmation or objection): NEVER modifies audit conclusion or auto-closes finding.
pub fn Store::respond_to_finding(
  self : Store,
  finding_id : String,
  kind : String,
  text : String,
  actor : AuthUser,
) -> FindingResponseRecord raise @plugin_kit.ApiFail {
  let (f, dom) = match self.get_finding_raw(finding_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("未找到对应的审计发现")
  }
  if !self.can_user_view_finding(f, dom, actor) {
    raise @plugin_kit.NotFound("未找到对应的审计发现")
  }
  if f.status == "draft" {
    raise @plugin_kit.Conflict("FINDING_DRAFT", "草稿状态的发现尚未进入事实确认阶段")
  }
  let txt = text.trim().to_owned()
  if txt == "" {
    raise @plugin_kit.BadRequest("TEXT_REQUIRED", "反馈内容不能为空")
  }
  let k = if kind == "confirm" || kind == "objection" || kind == "supplement" {
    kind
  } else {
    "confirm"
  }
  let rev_stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(revision_no), 0) FROM finding_responses WHERE finding_id = ?",
  )
  bind_str(rev_stmt, 1, finding_id)
  let mut rev_no : Int32 = 1
  try {
    if rev_stmt.step() {
      rev_no = col_int(rev_stmt, 0) + 1
    }
  } catch {
    _ => ()
  }
  finish_stmt(rev_stmt)

  let id = self.next_id("fr")
  let now = @plugin_kit.now_iso()
  let next_fact = if k == "confirm" {
    "confirmed"
  } else if k == "objection" {
    "disputed"
  } else {
    f.fact_status
  }
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO finding_responses (id, finding_id, author_id, author_name, kind, text, revision_no, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(ins, 1, id)
    bind_str(ins, 2, finding_id)
    bind_int(ins, 3, actor.userid)
    bind_str(ins, 4, actor.nickname)
    bind_str(ins, 5, k)
    bind_str(ins, 6, txt)
    bind_int(ins, 7, rev_no)
    bind_str(ins, 8, now)
    step_and_finalize(ins)

    // Note: status does NOT auto-close; only fact_status updates
    let up = prepare_stmt(
      self.conn,
      "UPDATE findings SET fact_status = ?, row_version = row_version + 1, updated_at = ? WHERE id = ?",
    )
    bind_str(up, 1, next_fact)
    bind_str(up, 2, now)
    bind_str(up, 3, finding_id)
    step_and_finalize(up)
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.record_audit_event(
    dom,
    "finding",
    finding_id,
    actor.userid,
    actor.nickname,
    "finding.respond",
    after_json="{\"kind\":\"\{k}\",\"factStatus\":\"\{next_fact}\",\"revisionNo\":\{rev_no}}",
  )
  {
    id,
    finding_id,
    author_id: actor.userid,
    author_name: actor.nickname,
    kind: k,
    text: txt,
    revision_no: rev_no,
    created_at: now,
  }
}

///|
pub fn Store::issue_finding(
  self : Store,
  finding_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> FindingRecord raise @plugin_kit.ApiFail {
  let (f, dom) = match self.get_finding_raw(finding_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("未找到对应的审计发现")
  }
  let _ = self.get_project_for_user(f.project_id, actor)
  if !actor.can_lead_project() {
    raise @plugin_kit.Forbidden("仅主审或内审负责人可正式下发发现")
  }
  if f.status != "draft" && f.status != "fact_check" {
    raise @plugin_kit.Conflict("INVALID_TRANSITION", "当前状态不允许重复下发")
  }
  let auditee_id = {
    let a = json_int(body, "auditeeId", 0)
    if a > 0 { a } else { f.auditee_id }
  }
  let auditee_name = {
    let an = json_str(body, "auditeeName", "").trim().to_owned()
    if an != "" { an } else { f.auditee_name }
  }
  let now = @plugin_kit.now_iso()
  let acts = self.list_actions_for_finding(finding_id)
  let next_status = if acts.length() > 0 { "remediating" } else { "issued" }
  let up = prepare_stmt(
    self.conn,
    "UPDATE findings SET status = ?, auditee_id = ?, auditee_name = ?, row_version = row_version + 1, updated_at = ? WHERE id = ?",
  )
  bind_str(up, 1, next_status)
  bind_int(up, 2, auditee_id)
  bind_str(up, 3, auditee_name)
  bind_str(up, 4, now)
  bind_str(up, 5, finding_id)
  step_and_finalize(up)
  if auditee_id > 0 {
    self.enqueue_outbox(
      dom,
      auditee_id,
      "新内审发现已下发：\{f.code}",
      "发现「\{f.title}」已下发，请确认事实并推进整改措施。",
      link_query="findings",
    )
  }
  self.record_audit_event(
    dom,
    "finding",
    finding_id,
    actor.userid,
    actor.nickname,
    "finding.issue",
    before_json="{\"status\":\"\{f.status}\"}",
    after_json="{\"status\":\"\{next_status}\"}",
  )
  self.get_finding_raw(finding_id).unwrap().0
}

///|
pub fn Store::assign_action(
  self : Store,
  finding_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> ActionRecord raise @plugin_kit.ApiFail {
  let (f, dom) = match self.get_finding_raw(finding_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("未找到对应的审计发现")
  }
  let _ = self.get_project_for_user(f.project_id, actor)
  if !actor.can_lead_project() {
    raise @plugin_kit.Forbidden("仅主审或内审负责人可分派整改措施")
  }
  if f.status == "closed" {
    raise @plugin_kit.Conflict("FINDING_CLOSED", "已关闭的发现需先复开才能新增整改措施")
  }
  let title = json_str(body, "title", "").trim().to_owned()
  let owner_id = json_int(body, "ownerId", 0)
  let owner_name = json_str(body, "ownerName", "").trim().to_owned()
  let due_date = json_str(body, "dueDate", "").trim().to_owned()
  if title == "" || owner_id <= 0 || due_date == "" {
    raise @plugin_kit.BadRequest("FIELDS_REQUIRED", "整改措施标题、责任人与原期限不能为空")
  }
  let action_type = {
    let t = json_str(body, "actionType", "long_term")
    if t == "interim" { "interim" } else { "long_term" }
  }
  let id = self.next_id("act")
  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO actions (id, workspace_id, domain_id, finding_id, project_id, title, action_type, owner_id, owner_name, original_due, current_due, status, completion_note, evidence_file_id, submitted_at, verified_at, verified_by, row_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', '', '', '', '', 0, 1, ?, ?)",
    )
    bind_str(ins, 1, id)
    bind_str(ins, 2, DEFAULT_WORKSPACE_ID)
    bind_str(ins, 3, dom)
    bind_str(ins, 4, finding_id)
    bind_str(ins, 5, f.project_id)
    bind_str(ins, 6, title)
    bind_str(ins, 7, action_type)
    bind_int(ins, 8, owner_id)
    bind_str(
      ins,
      9,
      if owner_name == "" { "成员#\{owner_id}" } else { owner_name },
    )
    bind_str(ins, 10, due_date)
    bind_str(ins, 11, due_date)
    bind_str(ins, 12, now)
    bind_str(ins, 13, now)
    step_and_finalize(ins)

    if f.status == "issued" || f.status == "reopened" {
      let upf = prepare_stmt(
        self.conn,
        "UPDATE findings SET status = 'remediating', row_version = row_version + 1, updated_at = ? WHERE id = ?",
      )
      bind_str(upf, 1, now)
      bind_str(upf, 2, finding_id)
      step_and_finalize(upf)
    }
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.enqueue_outbox(
    dom,
    owner_id,
    "新整改措施分派：\{title}",
    "关联发现 \{f.code}，原整改期限 \{due_date}。",
    link_query="findings",
  )
  self.record_audit_event(
    dom,
    "action",
    id,
    actor.userid,
    actor.nickname,
    "action.assign",
    after_json="{\"findingId\":\"\{finding_id}\",\"ownerId\":\{owner_id},\"originalDue\":\"\{due_date}\"}",
  )
  self.get_action_raw(id).unwrap()
}

///|
pub fn Store::get_action_raw(
  self : Store,
  action_id : String,
) -> ActionRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, finding_id, project_id, title, action_type, owner_id, owner_name, original_due, current_due, status, completion_note, evidence_file_id, submitted_at, verified_at, verified_by, row_version, created_at, updated_at FROM actions WHERE id = ?",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, action_id)
  let mut res : ActionRecord? = None
  try {
    if stmt.step() {
      res = Some({
        id: col_str(stmt, 0),
        finding_id: col_str(stmt, 1),
        project_id: col_str(stmt, 2),
        title: col_str(stmt, 3),
        action_type: col_str(stmt, 4),
        owner_id: col_int(stmt, 5),
        owner_name: col_str(stmt, 6),
        original_due: col_str(stmt, 7),
        current_due: col_str(stmt, 8),
        status: col_str(stmt, 9),
        completion_note: col_str(stmt, 10),
        evidence_file_id: col_str(stmt, 11),
        submitted_at: col_str(stmt, 12),
        verified_at: col_str(stmt, 13),
        verified_by: col_int(stmt, 14),
        row_version: col_int(stmt, 15),
        created_at: col_str(stmt, 16),
        updated_at: col_str(stmt, 17),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  res
}

///|
/// Approve due-date extension: preserves `original_due` untouched (AU-04).
pub fn Store::approve_action_extension(
  self : Store,
  action_id : String,
  new_due : String,
  reason : String,
  actor : AuthUser,
) -> ActionRecord raise @plugin_kit.ApiFail {
  let act = match self.get_action_raw(action_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("未找到对应的整改措施")
  }
  let p = self.get_project_for_user(act.project_id, actor)
  if !actor.can_approve_project() && !actor.can_lead_project() {
    raise @plugin_kit.Forbidden("仅内审负责人或项目主审可批准整改延期")
  }
  if act.status == "verified" || act.status == "cancelled" {
    raise @plugin_kit.Conflict("ACTION_CLOSED", "已验证或已取消的措施无需延期")
  }
  let nd = new_due.trim().to_owned()
  let rsn = reason.trim().to_owned()
  if nd == "" || rsn == "" {
    raise @plugin_kit.BadRequest("FIELDS_REQUIRED", "新截止日期与延期理由不能为空")
  }
  if nd <= act.current_due {
    raise @plugin_kit.BadRequest("INVALID_DUE_DATE", "新截止日期必须晚于当前截止日期")
  }
  let now = @plugin_kit.now_iso()
  let ext_id = self.next_id("ext")
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO action_extensions (id, action_id, previous_due, new_due, reason, approved_by, approved_by_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(ins, 1, ext_id)
    bind_str(ins, 2, action_id)
    bind_str(ins, 3, act.current_due)
    bind_str(ins, 4, nd)
    bind_str(ins, 5, rsn)
    bind_int(ins, 6, actor.userid)
    bind_str(ins, 7, actor.nickname)
    bind_str(ins, 8, now)
    step_and_finalize(ins)

    // CRITICAL: original_due is NEVER modified
    let up = prepare_stmt(
      self.conn,
      "UPDATE actions SET current_due = ?, row_version = row_version + 1, updated_at = ? WHERE id = ?",
    )
    bind_str(up, 1, nd)
    bind_str(up, 2, now)
    bind_str(up, 3, action_id)
    step_and_finalize(up)
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.record_audit_event(
    p.domain_id,
    "action",
    action_id,
    actor.userid,
    actor.nickname,
    "action.extension.approve",
    before_json="{\"currentDue\":\"\{act.current_due}\",\"originalDue\":\"\{act.original_due}\"}",
    after_json="{\"currentDue\":\"\{nd}\",\"originalDue\":\"\{act.original_due}\"}",
    reason=rsn,
  )
  self.get_action_raw(action_id).unwrap()
}

///|
/// Submit remediation completion evidence (owner-only).
pub fn Store::submit_remediation(
  self : Store,
  action_id : String,
  completion_note : String,
  evidence_file_id : String,
  actor : AuthUser,
) -> ActionRecord raise @plugin_kit.ApiFail {
  let act = match self.get_action_raw(action_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("未找到对应的整改措施")
  }
  if actor.userid != act.owner_id {
    raise @plugin_kit.Forbidden("仅整改措施责任人可提交完成证明")
  }
  if act.status == "verified" {
    raise @plugin_kit.Conflict("ALREADY_VERIFIED", "该整改措施已验证通过")
  }
  let note = completion_note.trim().to_owned()
  if note == "" {
    raise @plugin_kit.BadRequest("NOTE_REQUIRED", "请填写整改完成情况说明")
  }
  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let up = prepare_stmt(
      self.conn,
      "UPDATE actions SET status = 'submitted', completion_note = ?, evidence_file_id = ?, submitted_at = ?, row_version = row_version + 1, updated_at = ? WHERE id = ?",
    )
    bind_str(up, 1, note)
    bind_str(up, 2, evidence_file_id)
    bind_str(up, 3, now)
    bind_str(up, 4, now)
    bind_str(up, 5, action_id)
    step_and_finalize(up)

    let upf = prepare_stmt(
      self.conn,
      "UPDATE findings SET status = 'verification', row_version = row_version + 1, updated_at = ? WHERE id = ? AND status IN ('issued','remediating','reopened')",
    )
    bind_str(upf, 1, now)
    bind_str(upf, 2, act.finding_id)
    step_and_finalize(upf)
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.record_audit_event(
    "procurement",
    "action",
    action_id,
    actor.userid,
    actor.nickname,
    "action.submit",
    after_json="{\"status\":\"submitted\",\"evidenceFileId\":\"\{evidence_file_id}\"}",
  )
  self.get_action_raw(action_id).unwrap()
}

///|
/// Recompute finding closure gate inside an active transaction:
/// Closes finding ONLY when ALL non-cancelled actions are verified OR an active risk_acceptance exists.
fn Store::recompute_finding_closure_tx(
  self : Store,
  finding_id : String,
  dom : String,
  actor : AuthUser,
  now : String,
) -> Bool raise @plugin_kit.ApiFail {
  let acts = self.list_actions_for_finding(finding_id)
  let ra = self.get_active_risk_acceptance(finding_id)
  let mut all_verified = acts.length() > 0
  for a in acts {
    if a.status != "cancelled" && a.status != "verified" {
      all_verified = false
      break
    }
  }
  let has_ra = ra is Some(_)
  if all_verified || has_ra {
    let ra_id = match ra {
      Some(r) => r.id
      None => ""
    }
    let up = prepare_stmt(
      self.conn,
      "UPDATE findings SET status = 'closed', risk_accepted = ?, risk_acceptance_id = ?, closed_at = ?, row_version = row_version + 1, updated_at = ? WHERE id = ?",
    )
    bind_bool(up, 1, has_ra)
    bind_str(up, 2, ra_id)
    bind_str(up, 3, now)
    bind_str(up, 4, now)
    bind_str(up, 5, finding_id)
    step_and_finalize(up)
    self.record_audit_event(
      dom,
      "finding",
      finding_id,
      actor.userid,
      actor.nickname,
      "finding.auto_close",
      after_json="{\"status\":\"closed\",\"riskAccepted\":\{has_ra}}",
    )
    return true
  }
  false
}

///|
/// Independent verification of remediation action (AU-05):
/// - Strictly rejects action owner verifying own remediation (SELF_VERIFY_FORBIDDEN)
/// - Failed verification transitions action back to `open` and finding back to `remediating`
/// - Passed verification recomputes finding auto-closure gate in same transaction
pub fn Store::verify_action(
  self : Store,
  action_id : String,
  result : String,
  note : String,
  evidence_id : String,
  verified_at_override : String,
  actor : AuthUser,
) -> (ActionRecord, Bool) raise @plugin_kit.ApiFail {
  let act = match self.get_action_raw(action_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("未找到对应的整改措施")
  }
  let p = self.get_project_for_user(act.project_id, actor)
  if !actor.can_review() && !actor.can_lead_project() {
    raise @plugin_kit.Forbidden("无权执行独立整改验证")
  }
  if actor.userid == act.owner_id {
    raise @plugin_kit.Forbidden("SELF_VERIFY_FORBIDDEN: 被审整改责任人不得验证本人整改措施")
  }
  if act.status != "submitted" {
    raise @plugin_kit.Conflict("ACTION_NOT_SUBMITTED", "仅已提交完成证明的措施可执行验证")
  }
  if result != "passed" && result != "failed" {
    raise @plugin_kit.BadRequest("INVALID_RESULT", "验证结果仅支持 passed 或 failed")
  }
  if result == "failed" && note.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest("REASON_REQUIRED", "验证不通过退回时必须填写原因")
  }
  let now = if verified_at_override.trim().to_owned() != "" {
    verified_at_override.trim().to_owned()
  } else {
    @plugin_kit.now_iso()
  }
  let ver_id = self.next_id("ver")
  let mut finding_closed = false

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO verifications (id, action_id, verifier_id, verifier_name, result, note, evidence_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(ins, 1, ver_id)
    bind_str(ins, 2, action_id)
    bind_int(ins, 3, actor.userid)
    bind_str(ins, 4, actor.nickname)
    bind_str(ins, 5, result)
    bind_str(ins, 6, note.trim().to_owned())
    bind_str(ins, 7, evidence_id)
    bind_str(ins, 8, now)
    step_and_finalize(ins)

    if result == "passed" {
      let up = prepare_stmt(
        self.conn,
        "UPDATE actions SET status = 'verified', verified_at = ?, verified_by = ?, row_version = row_version + 1, updated_at = ? WHERE id = ?",
      )
      bind_str(up, 1, now)
      bind_int(up, 2, actor.userid)
      bind_str(up, 3, now)
      bind_str(up, 4, action_id)
      step_and_finalize(up)
      finding_closed = self.recompute_finding_closure_tx(
        act.finding_id,
        p.domain_id,
        actor,
        now,
      )
    } else {
      let up = prepare_stmt(
        self.conn,
        "UPDATE actions SET status = 'open', row_version = row_version + 1, updated_at = ? WHERE id = ?",
      )
      bind_str(up, 1, now)
      bind_str(up, 2, action_id)
      step_and_finalize(up)

      let upf = prepare_stmt(
        self.conn,
        "UPDATE findings SET status = 'remediating', row_version = row_version + 1, updated_at = ? WHERE id = ?",
      )
      bind_str(upf, 1, now)
      bind_str(upf, 2, act.finding_id)
      step_and_finalize(upf)
    }
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.record_audit_event(
    p.domain_id,
    "action",
    action_id,
    actor.userid,
    actor.nickname,
    "action.verify.\{result}",
    after_json="{\"result\":\"\{result}\",\"findingClosed\":\{finding_closed}}",
    reason=note.trim().to_owned(),
  )
  (self.get_action_raw(action_id).unwrap(), finding_closed)
}

///|
/// Authorized Risk Acceptance (AU-05): separately flagged, does NOT count as remediated completion.
pub fn Store::accept_finding_risk(
  self : Store,
  finding_id : String,
  reason : String,
  expires_on : String,
  actor : AuthUser,
) -> (RiskAcceptanceRecord, FindingRecord) raise @plugin_kit.ApiFail {
  let (f, dom) = match self.get_finding_raw(finding_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("未找到对应的审计发现")
  }
  let _ = self.get_project_for_user(f.project_id, actor)
  if !actor.can_accept_risk() {
    raise @plugin_kit.Forbidden("仅授权风险接受人或内审负责人可签署书面风险接受")
  }
  let rsn = reason.trim().to_owned()
  let exp = expires_on.trim().to_owned()
  if rsn == "" || exp == "" {
    raise @plugin_kit.BadRequest("FIELDS_REQUIRED", "风险接受理由与到期日期不能为空")
  }
  let id = self.next_id("ra")
  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO risk_acceptances (id, workspace_id, domain_id, finding_id, approver_id, approver_name, reason, expires_on, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)",
    )
    bind_str(ins, 1, id)
    bind_str(ins, 2, DEFAULT_WORKSPACE_ID)
    bind_str(ins, 3, dom)
    bind_str(ins, 4, finding_id)
    bind_int(ins, 5, actor.userid)
    bind_str(ins, 6, actor.nickname)
    bind_str(ins, 7, rsn)
    bind_str(ins, 8, exp)
    bind_str(ins, 9, now)
    step_and_finalize(ins)

    let _ = self.recompute_finding_closure_tx(finding_id, dom, actor, now)
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.record_audit_event(
    dom,
    "finding",
    finding_id,
    actor.userid,
    actor.nickname,
    "finding.risk_accept",
    after_json="{\"riskAcceptanceId\":\"\{id}\",\"expiresOn\":\"\{exp}\"}",
    reason=rsn,
  )
  let ra : RiskAcceptanceRecord = {
    id,
    finding_id,
    approver_id: actor.userid,
    approver_name: actor.nickname,
    reason: rsn,
    expires_on: exp,
    status: "active",
    created_at: now,
  }
  (ra, self.get_finding_raw(finding_id).unwrap().0)
}

///|
/// Reopen a closed finding upon recurrence (AU-06): preserves prior conclusion and adds reopen event.
pub fn Store::reopen_finding(
  self : Store,
  finding_id : String,
  reason : String,
  evidence_id : String,
  actor : AuthUser,
) -> (FindingReopenRecord, FindingRecord) raise @plugin_kit.ApiFail {
  let (f, dom) = match self.get_finding_raw(finding_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("未找到对应的审计发现")
  }
  let _ = self.get_project_for_user(f.project_id, actor)
  if !actor.can_lead_project() && !actor.can_review() {
    raise @plugin_kit.Forbidden("无权复开已关闭发现")
  }
  if f.status != "closed" {
    raise @plugin_kit.Conflict("FINDING_NOT_CLOSED", "仅已关闭状态的发现允许复发复开")
  }
  let rsn = reason.trim().to_owned()
  if rsn == "" {
    raise @plugin_kit.BadRequest("REASON_REQUIRED", "复开必须填写复发证据与原因说明")
  }
  let prior_conclusion = if f.risk_accepted {
    "原关闭方式：书面风险接受 (\{f.closed_at})"
  } else {
    "原关闭方式：措施全部验证通过 (\{f.closed_at})"
  }
  let id = self.next_id("ro")
  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO finding_reopens (id, finding_id, reason, evidence_id, actor_id, actor_name, prior_conclusion, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(ins, 1, id)
    bind_str(ins, 2, finding_id)
    bind_str(ins, 3, rsn)
    bind_str(ins, 4, evidence_id)
    bind_int(ins, 5, actor.userid)
    bind_str(ins, 6, actor.nickname)
    bind_str(ins, 7, prior_conclusion)
    bind_str(ins, 8, now)
    step_and_finalize(ins)

    // Revoke active risk acceptances on reopen
    let rev = prepare_stmt(
      self.conn,
      "UPDATE risk_acceptances SET status = 'revoked' WHERE finding_id = ? AND status = 'active'",
    )
    bind_str(rev, 1, finding_id)
    step_and_finalize(rev)

    let up = prepare_stmt(
      self.conn,
      "UPDATE findings SET status = 'reopened', risk_accepted = 0, risk_acceptance_id = '', reopen_count = reopen_count + 1, row_version = row_version + 1, updated_at = ? WHERE id = ?",
    )
    bind_str(up, 1, now)
    bind_str(up, 2, finding_id)
    step_and_finalize(up)
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.record_audit_event(
    dom,
    "finding",
    finding_id,
    actor.userid,
    actor.nickname,
    "finding.reopen",
    before_json="{\"status\":\"closed\",\"priorConclusion\":\"\{prior_conclusion}\"}",
    after_json="{\"status\":\"reopened\"}",
    reason=rsn,
  )
  let rec : FindingReopenRecord = {
    id,
    finding_id,
    reason: rsn,
    evidence_id,
    actor_id: actor.userid,
    actor_name: actor.nickname,
    prior_conclusion,
    created_at: now,
  }
  (rec, self.get_finding_raw(finding_id).unwrap().0)
}

///|
pub fn Store::list_report_versions(
  self : Store,
  project_id : String,
) -> Array[ReportVersionRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, project_id, version_no, title, scope_limitations, management_response, manifest_json, status, released_by, released_by_name, released_at, created_at FROM report_versions WHERE project_id = ? ORDER BY version_no DESC",
  ) catch {
    _ => return []
  }
  bind_str(stmt, 1, project_id)
  let out : Array[ReportVersionRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        project_id: col_str(stmt, 1),
        version_no: col_int(stmt, 2),
        title: col_str(stmt, 3),
        scope_limitations: col_str(stmt, 4),
        management_response: col_str(stmt, 5),
        manifest_json: col_str(stmt, 6),
        status: col_str(stmt, 7),
        released_by: col_int(stmt, 8),
        released_by_name: col_str(stmt, 9),
        released_at: col_str(stmt, 10),
        created_at: col_str(stmt, 11),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::preview_report(
  self : Store,
  project_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let p = self.get_project_for_user(project_id, actor)
  let wps = self.list_workpapers(project_id, actor)
  let fds = self.list_findings(actor, project_id=project_id)
  let pops = self.list_populations(project_id)
  let sets = self.list_sample_sets(project_id)
  let unaccepted_wps : Array[Json] = []
  let evidence_digests : Array[Json] = []
  for w in wps {
    if w.status != "accepted" {
      unaccepted_wps.push(Json::string("\{w.ref_code} (\{w.status})"))
    }
    match parse_json_or_array(w.locked_evidence_json) {
      Array(items) =>
        for it in items {
          evidence_digests.push(it)
        }
      _ => ()
    }
  }
  let finding_summaries = fds.map(fn(f) {
    let fm : Map[String, Json] = Map([])
    fm["code"] = Json::string(f.code)
    fm["title"] = Json::string(f.title)
    fm["severity"] = Json::string(f.severity)
    fm["status"] = Json::string(f.status)
    fm["factStatus"] = Json::string(f.fact_status)
    Json::object(fm)
  })
  let m : Map[String, Json] = Map([])
  m["projectId"] = Json::string(p.id)
  m["projectCode"] = Json::string(p.code)
  m["projectName"] = Json::string(p.name)
  m["title"] = Json::string(
    json_str(body, "title", "\{p.name} 审计报告草稿"),
  )
  m["scopeLimitations"] = Json::string(
    json_str(
      body,
      "scopeLimitations",
      "本报告仅基于本次抽样测试与已获取证据出具内部管理建议，不构成法定财务报表审计意见。",
    ),
  )
  m["managementResponse"] = Json::string(json_str(body, "managementResponse", ""))
  m["readyToRelease"] = Json::boolean(
    wps.length() > 0 && unaccepted_wps.length() == 0,
  )
  m["unacceptedWorkpapers"] = Json::array(unaccepted_wps)
  m["populationCount"] = Json::number(pops.length().to_double())
  m["sampleSetCount"] = Json::number(sets.length().to_double())
  m["workpaperCount"] = Json::number(wps.length().to_double())
  m["findings"] = Json::array(finding_summaries)
  m["evidenceDigests"] = Json::array(evidence_digests)
  Json::object(m)
}

///|
/// Release immutable report version (AU-03):
/// Requires ALL workpapers accepted and independent reviewer != project lead.
/// Subsequent releases create version_no + 1 without altering prior versions' evidence digests.
pub fn Store::release_report(
  self : Store,
  project_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> ReportVersionRecord raise @plugin_kit.ApiFail {
  let p = self.get_project_for_user(project_id, actor)
  if !actor.can_review() {
    raise @plugin_kit.Forbidden("仅独立复核人可冻结发布审计报告")
  }
  if actor.userid == p.lead_id {
    raise @plugin_kit.Forbidden("SELF_REVIEW_FORBIDDEN: 项目主审不得自审发布正式审计报告，须由独立复核人签署")
  }
  let wps = self.list_workpapers(project_id, actor)
  if wps.length() == 0 {
    raise @plugin_kit.BadRequest("NO_WORKPAPERS", "项目尚无底稿，不能发布报告")
  }
  for w in wps {
    if w.status != "accepted" {
      raise @plugin_kit.Conflict(
        "UNACCEPTED_WORKPAPERS",
        "存在未复核通过的底稿（\{w.ref_code}），重大事项未复核不能发布报告",
      )
    }
  }
  let preview = self.preview_report(project_id, body, actor)
  let ver_stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(version_no), 0) FROM report_versions WHERE project_id = ?",
  )
  bind_str(ver_stmt, 1, project_id)
  let mut max_ver : Int32 = 0
  try {
    if ver_stmt.step() {
      max_ver = col_int(ver_stmt, 0)
    }
  } catch {
    _ => ()
  }
  finish_stmt(ver_stmt)
  let ver_no = max_ver + 1
  let title = {
    let t = json_str(body, "title", "").trim().to_owned()
    if t == "" { "\{p.name} 正式内审报告 v\{ver_no}" } else { t }
  }
  let scope_lim = json_str(
    body,
    "scopeLimitations",
    "本次内部审计结论限于已冻结抽样总体与审核证据，不构成法定审计意见。",
  )
  let mgmt_resp = json_str(body, "managementResponse", "")
  let id = self.next_id("rep")
  let now = @plugin_kit.now_iso()

  let open_findings = scalar_i64(
    self.conn,
    "SELECT COUNT(*) FROM findings WHERE project_id = '\{project_id}' AND status != 'closed'",
  )
  let next_proj_status = if open_findings > 0L { "followup" } else { "reported" }

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO report_versions (id, workspace_id, domain_id, project_id, version_no, title, scope_limitations, management_response, manifest_json, status, released_by, released_by_name, released_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'released', ?, ?, ?, ?)",
    )
    bind_str(ins, 1, id)
    bind_str(ins, 2, DEFAULT_WORKSPACE_ID)
    bind_str(ins, 3, p.domain_id)
    bind_str(ins, 4, project_id)
    bind_int(ins, 5, ver_no)
    bind_str(ins, 6, title)
    bind_str(ins, 7, scope_lim)
    bind_str(ins, 8, mgmt_resp)
    bind_str(ins, 9, preview.stringify())
    bind_int(ins, 10, actor.userid)
    bind_str(ins, 11, actor.nickname)
    bind_str(ins, 12, now)
    bind_str(ins, 13, now)
    step_and_finalize(ins)

    if p.status != "closed" && p.status != "aborted" {
      let up = prepare_stmt(
        self.conn,
        "UPDATE audit_projects SET status = ?, row_version = row_version + 1, updated_at = ? WHERE id = ?",
      )
      bind_str(up, 1, next_proj_status)
      bind_str(up, 2, now)
      bind_str(up, 3, project_id)
      step_and_finalize(up)
    }
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.record_audit_event(
    p.domain_id,
    "report",
    id,
    actor.userid,
    actor.nickname,
    "report.release",
    after_json="{\"versionNo\":\{ver_no},\"projectStatus\":\"\{next_proj_status}\"}",
  )
  {
    id,
    project_id,
    version_no: ver_no,
    title,
    scope_limitations: scope_lim,
    management_response: mgmt_resp,
    manifest_json: preview.stringify(),
    status: "released",
    released_by: actor.userid,
    released_by_name: actor.nickname,
    released_at: now,
    created_at: now,
  }
}

///|
/// Close project gate (AU-06):
/// Returns Err(blocking_items) for HTTP 422 if no released report or any finding is unclosed.
pub fn Store::close_project_check(
  self : Store,
  project_id : String,
  actor : AuthUser,
) -> Result[AuditProjectRecord, Array[Json]] raise @plugin_kit.ApiFail {
  let p = self.get_project_for_user(project_id, actor)
  if !actor.can_lead_project() {
    raise @plugin_kit.Forbidden("仅主审或内审负责人可关闭项目")
  }
  if p.status == "closed" {
    return Ok(p)
  }
  if p.status == "aborted" {
    raise @plugin_kit.Conflict("PROJECT_ABORTED", "已中止的项目无法关闭")
  }
  let blockers : Array[Json] = []
  let reports = self.list_report_versions(project_id)
  if reports.length() == 0 {
    let bm : Map[String, Json] = Map([])
    bm["type"] = Json::string("report")
    bm["code"] = Json::string("NO_RELEASED_REPORT")
    bm["message"] = Json::string("项目尚未发布正式审计报告，无法关闭")
    blockers.push(Json::object(bm))
  }
  let fds = self.list_findings(actor, project_id=project_id)
  for f in fds {
    if f.status != "closed" {
      let bm : Map[String, Json] = Map([])
      bm["type"] = Json::string("finding")
      bm["id"] = Json::string(f.id)
      bm["code"] = Json::string(f.code)
      bm["title"] = Json::string(f.title)
      bm["status"] = Json::string(f.status)
      bm["message"] = Json::string("发现 \{f.code} 尚未处置关闭（当前状态：\{f.status}）")
      blockers.push(Json::object(bm))
    }
  }
  if blockers.length() > 0 {
    return Err(blockers)
  }
  let now = @plugin_kit.now_iso()
  let up = prepare_stmt(
    self.conn,
    "UPDATE audit_projects SET status = 'closed', row_version = row_version + 1, updated_at = ? WHERE id = ?",
  )
  bind_str(up, 1, now)
  bind_str(up, 2, project_id)
  step_and_finalize(up)
  self.record_audit_event(
    p.domain_id,
    "audit_project",
    project_id,
    actor.userid,
    actor.nickname,
    "project.close",
    before_json="{\"status\":\"\{p.status}\"}",
    after_json="{\"status\":\"closed\"}",
  )
  Ok(self.get_project_raw(project_id).unwrap())
}

///|
/// Abort project (AU-06): ONLY allowed before `reported` status, requires explicit reason.
pub fn Store::abort_project(
  self : Store,
  project_id : String,
  reason : String,
  actor : AuthUser,
) -> AuditProjectRecord raise @plugin_kit.ApiFail {
  let p = self.get_project_for_user(project_id, actor)
  if !actor.can_lead_project() {
    raise @plugin_kit.Forbidden("仅主审或内审负责人可中止项目")
  }
  if p.status == "reported" || p.status == "followup" || p.status == "closed" ||
    p.status == "aborted" {
    raise @plugin_kit.Conflict(
      "CANNOT_ABORT_AFTER_REPORT",
      "审计报告发布后（当前状态：\{p.status}）不允许中止项目",
    )
  }
  let rsn = reason.trim().to_owned()
  if rsn == "" {
    raise @plugin_kit.BadRequest("REASON_REQUIRED", "项目中止必须填写原因说明")
  }
  let now = @plugin_kit.now_iso()
  let up = prepare_stmt(
    self.conn,
    "UPDATE audit_projects SET status = 'aborted', abort_reason = ?, row_version = row_version + 1, updated_at = ? WHERE id = ?",
  )
  bind_str(up, 1, rsn)
  bind_str(up, 2, now)
  bind_str(up, 3, project_id)
  step_and_finalize(up)
  self.record_audit_event(
    p.domain_id,
    "audit_project",
    project_id,
    actor.userid,
    actor.nickname,
    "project.abort",
    before_json="{\"status\":\"\{p.status}\"}",
    after_json="{\"status\":\"aborted\"}",
    reason=rsn,
  )
  self.get_project_raw(project_id).unwrap()
}

///|
/// Handover project lead upon departure (AU-07): traceable transfer & optional departing user deactivation.
pub fn Store::handover_project(
  self : Store,
  project_id : String,
  new_lead_id : Int32,
  new_lead_name : String,
  reason : String,
  deactivate_previous : Bool,
  actor : AuthUser,
) -> AuditProjectRecord raise @plugin_kit.ApiFail {
  let p = self.get_project_for_user(project_id, actor)
  if !actor.can_manage_settings() && !actor.can_approve_project() {
    raise @plugin_kit.Forbidden("仅管理员或内审负责人可执行主审转交")
  }
  if new_lead_id <= 0 {
    raise @plugin_kit.BadRequest("INVALID_USER", "请指定新的项目主审")
  }
  if new_lead_id == p.reviewer_id {
    raise @plugin_kit.Conflict(
      "SELF_REVIEW_FORBIDDEN",
      "新主审不得与该项目独立复核人相同",
    )
  }
  let rsn = if reason.trim().to_owned() == "" {
    "人员离职/岗位调整显式转交"
  } else {
    reason.trim().to_owned()
  }
  let nname = if new_lead_name.trim().to_owned() == "" {
    "成员#\{new_lead_id}"
  } else {
    new_lead_name.trim().to_owned()
  }
  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let up = prepare_stmt(
      self.conn,
      "UPDATE audit_projects SET lead_id = ?, lead_name = ?, row_version = row_version + 1, updated_at = ? WHERE id = ?",
    )
    bind_int(up, 1, new_lead_id)
    bind_str(up, 2, nname)
    bind_str(up, 3, now)
    bind_str(up, 4, project_id)
    step_and_finalize(up)

    if deactivate_previous {
      let deact = prepare_stmt(
        self.conn,
        "UPDATE role_bindings SET active = 0, updated_at = ? WHERE userid = ?",
      )
      bind_str(deact, 1, now)
      bind_int(deact, 2, p.lead_id)
      step_and_finalize(deact)
    }
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.record_audit_event(
    p.domain_id,
    "audit_project",
    project_id,
    actor.userid,
    actor.nickname,
    "project.handover",
    before_json="{\"leadId\":\{p.lead_id},\"leadName\":\"\{p.lead_name}\"}",
    after_json="{\"leadId\":\{new_lead_id},\"leadName\":\"\{nname}\",\"deactivatedPrevious\":\{deactivate_previous}}",
    reason=rsn,
  )
  self.get_project_raw(project_id).unwrap()
}

///|
/// Project metrics with exact original-due-date on-time remediation rate (AU-04):
/// on_time_rate = verified_within_original_due / due_effective_actions_by_original_due
/// Approved extensions and risk acceptances are reported in separate buckets, NEVER inflating on-time rate.
pub fn Store::get_project_metrics(
  self : Store,
  project_id : String,
  as_of_date : String,
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let p = self.get_project_for_user(project_id, actor)
  let as_of = if as_of_date.trim().to_owned() == "" {
    date_prefix(@plugin_kit.now_iso())
  } else {
    date_prefix(as_of_date)
  }
  let fds = self.list_findings(actor, project_id=project_id)
  let mut total_findings = 0
  let mut closed_findings = 0
  let mut risk_accepted_findings = 0
  let mut remediated_closed_findings = 0
  let mut reopened_findings = 0

  let mut total_actions = 0
  let mut due_effective_actions = 0
  let mut on_time_verified_actions = 0
  let mut late_verified_actions = 0
  let mut extended_actions = 0
  let mut overdue_open_actions = 0

  for f in fds {
    total_findings = total_findings + 1
    if f.reopen_count > 0 {
      reopened_findings = reopened_findings + 1
    }
    if f.status == "closed" {
      closed_findings = closed_findings + 1
      if f.risk_accepted {
        risk_accepted_findings = risk_accepted_findings + 1
      } else {
        remediated_closed_findings = remediated_closed_findings + 1
      }
    }
    let acts = self.list_actions_for_finding(f.id)
    for a in acts {
      if a.status == "cancelled" {
        continue
      }
      total_actions = total_actions + 1
      let is_extended = a.current_due != a.original_due
      if is_extended {
        extended_actions = extended_actions + 1
      }
      let is_due = a.original_due <= as_of
      if is_due {
        due_effective_actions = due_effective_actions + 1
      }
      if a.status == "verified" {
        let vdate = date_prefix(a.verified_at)
        if vdate != "" && vdate <= a.original_due {
          on_time_verified_actions = on_time_verified_actions + 1
        } else {
          late_verified_actions = late_verified_actions + 1
        }
      } else if is_due {
        overdue_open_actions = overdue_open_actions + 1
      }
    }
  }

  let on_time_bp = if due_effective_actions > 0 {
    (on_time_verified_actions * 10000) / due_effective_actions
  } else {
    0
  }
  let risk_accept_bp = if total_findings > 0 {
    (risk_accepted_findings * 10000) / total_findings
  } else {
    0
  }

  let m : Map[String, Json] = Map([])
  m["projectId"] = Json::string(p.id)
  m["projectCode"] = Json::string(p.code)
  m["asOfDate"] = Json::string(as_of)
  m["timezone"] = Json::string("Asia/Shanghai")
  m["methodology"] = Json::string(
    "按期整改率 = 原期限内验证完成措施数 / 当期到期有效措施数（按 original_due 口径，批准延期与风险接受单列不计入按期完成）",
  )
  m["scopeLimitations"] = Json::string("仅统计当前权限范围内可见项目与有效措施。")
  m["totalFindings"] = Json::number(total_findings.to_double())
  m["closedFindings"] = Json::number(closed_findings.to_double())
  m["remediatedClosedFindings"] = Json::number(
    remediated_closed_findings.to_double(),
  )
  m["riskAcceptedFindings"] = Json::number(risk_accepted_findings.to_double())
  m["reopenedFindings"] = Json::number(reopened_findings.to_double())

  m["totalActions"] = Json::number(total_actions.to_double())
  m["dueEffectiveActions"] = Json::number(due_effective_actions.to_double())
  m["onTimeVerifiedActions"] = Json::number(on_time_verified_actions.to_double())
  m["lateVerifiedActions"] = Json::number(late_verified_actions.to_double())
  m["extendedActions"] = Json::number(extended_actions.to_double())
  m["overdueOpenActions"] = Json::number(overdue_open_actions.to_double())

  let rate_obj : Map[String, Json] = Map([])
  rate_obj["numerator"] = Json::number(on_time_verified_actions.to_double())
  rate_obj["denominator"] = Json::number(due_effective_actions.to_double())
  rate_obj["basisPoints"] = Json::number(on_time_bp.to_double())
  m["onTimeRemediationRate"] = Json::object(rate_obj)

  let ra_rate : Map[String, Json] = Map([])
  ra_rate["numerator"] = Json::number(risk_accepted_findings.to_double())
  ra_rate["denominator"] = Json::number(total_findings.to_double())
  ra_rate["basisPoints"] = Json::number(risk_accept_bp.to_double())
  m["riskAcceptanceRate"] = Json::object(ra_rate)
  Json::object(m)
}

///|
/// Dashboard summary scoped strictly to the caller's visibility (AU-02).
pub fn Store::get_dashboard(
  self : Store,
  user : AuthUser,
) -> Json {
  let projects = self.list_projects(user)
  let findings = self.list_findings(user)
  let ev_reqs = self.list_evidence_requests(user)
  let today = date_prefix(@plugin_kit.now_iso())

  let mut active_projects = 0
  for p in projects {
    if p.status != "closed" && p.status != "aborted" {
      active_projects = active_projects + 1
    }
  }
  let mut open_findings = 0
  let mut high_findings = 0
  let mut risk_accepted = 0
  let mut on_time_verified = 0
  let mut due_effective = 0
  let mut extended_count = 0
  let mut late_verified = 0

  for f in findings {
    if f.status != "closed" {
      open_findings = open_findings + 1
      if f.severity == "high" || f.severity == "critical" {
        high_findings = high_findings + 1
      }
    }
    if f.risk_accepted {
      risk_accepted = risk_accepted + 1
    }
    for a in self.list_actions_for_finding(f.id) {
      if a.status == "cancelled" {
        continue
      }
      if a.current_due != a.original_due {
        extended_count = extended_count + 1
      }
      if a.original_due <= today {
        due_effective = due_effective + 1
      }
      if a.status == "verified" {
        if date_prefix(a.verified_at) <= a.original_due {
          on_time_verified = on_time_verified + 1
        } else {
          late_verified = late_verified + 1
        }
      }
    }
  }
  let mut pending_requests = 0
  for er in ev_reqs {
    if er.0.status == "open" || er.0.status == "returned" {
      pending_requests = pending_requests + 1
    }
  }

  let m : Map[String, Json] = Map([])
  m["asOf"] = Json::string(@plugin_kit.now_iso())
  m["projectCount"] = Json::number(projects.length().to_double())
  m["activeProjectCount"] = Json::number(active_projects.to_double())
  m["findingCount"] = Json::number(findings.length().to_double())
  m["openFindingCount"] = Json::number(open_findings.to_double())
  m["highSeverityOpenCount"] = Json::number(high_findings.to_double())
  m["riskAcceptedCount"] = Json::number(risk_accepted.to_double())
  m["pendingEvidenceRequestCount"] = Json::number(pending_requests.to_double())
  m["onTimeVerifiedActions"] = Json::number(on_time_verified.to_double())
  m["dueEffectiveActions"] = Json::number(due_effective.to_double())
  m["lateVerifiedActions"] = Json::number(late_verified.to_double())
  m["extendedActions"] = Json::number(extended_count.to_double())
  m["onTimeRateBp"] = Json::number(
    (if due_effective > 0 { (on_time_verified * 10000) / due_effective } else { 0 }).to_double(),
  )
  Json::object(m)
}

///|
/// Delete unreferenced draft only (C5: whitelist kind, rejects formal records).
pub fn Store::delete_draft(
  self : Store,
  kind : String,
  id : String,
  actor : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  if !actor.can_lead_project() {
    raise @plugin_kit.Forbidden("无权删除草稿")
  }
  match kind {
    "project" => {
      let p = self.get_project_for_user(id, actor)
      if p.status != "draft" {
        raise @plugin_kit.Conflict("NOT_DRAFT", "仅草稿状态项目可删除")
      }
      let stmt = prepare_stmt(self.conn, "DELETE FROM audit_projects WHERE id = ? AND status = 'draft'")
      bind_str(stmt, 1, id)
      step_and_finalize(stmt)
      self.record_audit_event(
        p.domain_id,
        "audit_project",
        id,
        actor.userid,
        actor.nickname,
        "draft.delete",
      )
    }
    "workpaper" => {
      let wp = match self.get_workpaper_raw(id) {
        Some(x) => x
        None => raise @plugin_kit.NotFound("未找到底稿草稿")
      }
      let p = self.get_project_for_user(wp.project_id, actor)
      if wp.status != "draft" {
        raise @plugin_kit.Conflict("NOT_DRAFT", "仅草稿状态底稿可删除")
      }
      let ref_cnt = scalar_i64(
        self.conn,
        "SELECT COUNT(*) FROM findings WHERE workpaper_id = '\{id}'",
      )
      if ref_cnt > 0L {
        raise @plugin_kit.Conflict("DRAFT_REFERENCED", "底稿已被发现引用，不能删除")
      }
      let stmt = prepare_stmt(self.conn, "DELETE FROM workpapers WHERE id = ? AND status = 'draft'")
      bind_str(stmt, 1, id)
      step_and_finalize(stmt)
      self.record_audit_event(
        p.domain_id,
        "workpaper",
        id,
        actor.userid,
        actor.nickname,
        "draft.delete",
      )
    }
    "finding" => {
      let (f, dom) = match self.get_finding_raw(id) {
        Some(x) => x
        None => raise @plugin_kit.NotFound("未找到发现草稿")
      }
      let _ = self.get_project_for_user(f.project_id, actor)
      if f.status != "draft" {
        raise @plugin_kit.Conflict("NOT_DRAFT", "仅草稿状态发现可删除")
      }
      let stmt = prepare_stmt(self.conn, "DELETE FROM findings WHERE id = ? AND status = 'draft'")
      bind_str(stmt, 1, id)
      step_and_finalize(stmt)
      self.record_audit_event(
        dom,
        "finding",
        id,
        actor.userid,
        actor.nickname,
        "draft.delete",
      )
    }
    _ => raise @plugin_kit.BadRequest("INVALID_DRAFT_KIND", "仅支持删除 project / workpaper / finding 草稿")
  }
}

///|
/// CSV Import Preview (AU-07): validates every row, catches duplicate source_keys, never leaves partial formal data.
pub fn Store::preview_population_import(
  self : Store,
  project_id : String,
  csv_text : String,
  actor : AuthUser,
) -> (ImportRunRecord, Array[Json]) raise @plugin_kit.ApiFail {
  let p = self.get_project_for_user(project_id, actor)
  if !actor.can_perform_workpaper() {
    raise @plugin_kit.Forbidden("无权执行总体导入预检")
  }
  let rows = parse_csv_rows(csv_text)
  if rows.length() < 2 {
    raise @plugin_kit.BadRequest("EMPTY_CSV", "CSV 至少需包含表头与 1 行数据")
  }
  if rows.length() - 1 > 10000 {
    raise @plugin_kit.PayloadTooLarge("单次导入上限为 10,000 行")
  }
  let run_id = self.next_id("imp")
  let now = @plugin_kit.now_iso()
  let seen_keys : Map[String, Bool] = Map([])
  let mut valid_cnt : Int32 = 0
  let mut err_cnt : Int32 = 0
  let error_items : Array[Json] = []

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ins_run = prepare_stmt(
      self.conn,
      "INSERT INTO import_runs (id, workspace_id, domain_id, kind, project_id, status, total_rows, valid_rows, error_rows, committed_entity_id, created_by, created_at, updated_at) VALUES (?, ?, ?, 'population', ?, 'previewed', ?, 0, 0, '', ?, ?, ?)",
    )
    bind_str(ins_run, 1, run_id)
    bind_str(ins_run, 2, DEFAULT_WORKSPACE_ID)
    bind_str(ins_run, 3, p.domain_id)
    bind_str(ins_run, 4, project_id)
    bind_int(ins_run, 5, rows.length() - 1)
    bind_int(ins_run, 6, actor.userid)
    bind_str(ins_run, 7, now)
    bind_str(ins_run, 8, now)
    step_and_finalize(ins_run)

    for i in 1..<rows.length() {
      let r = rows[i]
      let sk = if r.length() > 0 { r[0].trim().to_owned() } else { "" }
      let amt_str = if r.length() > 1 { r[1].trim().to_owned() } else { "" }
      let cur = if r.length() > 2 && r[2].trim().to_owned() != "" {
        r[2].trim().to_owned().to_upper()
      } else {
        "CNY"
      }
      let stratum = if r.length() > 3 && r[3].trim().to_owned() != "" {
        r[3].trim().to_owned()
      } else {
        "常规采购"
      }
      let vendor = if r.length() > 4 { r[4].trim().to_owned() } else { "" }
      let summary = if r.length() > 5 { r[5].trim().to_owned() } else { "" }

      let mut row_err = ""
      let mut amt_minor = 0L
      if sk == "" {
        row_err = "MISSING_SOURCE_KEY: 来源键不能为空"
      } else if seen_keys.get(sk).unwrap_or(false) {
        row_err = "DUPLICATE_SOURCE_KEY: 来源键 '\{sk}' 在导入批次内重复"
      } else {
        match parse_amount_to_minor(amt_str) {
          Some(v) => amt_minor = v
          None => row_err = "INVALID_AMOUNT: 金额 '\{amt_str}' 格式无效"
        }
      }
      if row_err == "" {
        seen_keys[sk] = true
        valid_cnt = valid_cnt + 1
      } else {
        err_cnt = err_cnt + 1
        let em : Map[String, Json] = Map([])
        em["rowNo"] = Json::number((i + 1).to_double())
        em["sourceKey"] = Json::string(sk)
        em["error"] = Json::string(row_err)
        error_items.push(Json::object(em))
      }

      let payload : Map[String, Json] = Map([])
      payload["amountMinor"] = Json::number(amt_minor.to_double())
      payload["currency"] = Json::string(cur)
      payload["stratum"] = Json::string(stratum)
      payload["vendor"] = Json::string(vendor)
      payload["summary"] = Json::string(summary)

      let ir = prepare_stmt(
        self.conn,
        "INSERT INTO import_rows (id, run_id, row_no, source_key, payload_json, status, error_msg) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      bind_str(ir, 1, self.next_id("ir"))
      bind_str(ir, 2, run_id)
      bind_int(ir, 3, i + 1)
      bind_str(ir, 4, sk)
      bind_str(ir, 5, Json::object(payload).stringify())
      bind_str(ir, 6, if row_err == "" { "valid" } else { "error" })
      bind_str(ir, 7, row_err)
      step_and_finalize(ir)
    }

    let up = prepare_stmt(
      self.conn,
      "UPDATE import_runs SET valid_rows = ?, error_rows = ?, updated_at = ? WHERE id = ?",
    )
    bind_int(up, 1, valid_cnt)
    bind_int(up, 2, err_cnt)
    bind_str(up, 3, now)
    bind_str(up, 4, run_id)
    step_and_finalize(up)
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  let rec : ImportRunRecord = {
    id: run_id,
    kind: "population",
    project_id,
    status: "previewed",
    total_rows: rows.length() - 1,
    valid_rows: valid_cnt,
    error_rows: err_cnt,
    committed_entity_id: "",
    created_by: actor.userid,
    created_at: now,
    updated_at: now,
  }
  (rec, error_items)
}

///|
pub fn Store::get_import_run(
  self : Store,
  run_id : String,
) -> (ImportRunRecord, Array[Json])? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, kind, project_id, status, total_rows, valid_rows, error_rows, committed_entity_id, created_by, created_at, updated_at FROM import_runs WHERE id = ?",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, run_id)
  let mut rec : ImportRunRecord? = None
  try {
    if stmt.step() {
      rec = Some({
        id: col_str(stmt, 0),
        kind: col_str(stmt, 1),
        project_id: col_str(stmt, 2),
        status: col_str(stmt, 3),
        total_rows: col_int(stmt, 4),
        valid_rows: col_int(stmt, 5),
        error_rows: col_int(stmt, 6),
        committed_entity_id: col_str(stmt, 7),
        created_by: col_int(stmt, 8),
        created_at: col_str(stmt, 9),
        updated_at: col_str(stmt, 10),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  match rec {
    None => None
    Some(r) => {
      let errs : Array[Json] = []
      let es = prepare_stmt(
        self.conn,
        "SELECT row_no, source_key, error_msg FROM import_rows WHERE run_id = ? AND status = 'error' ORDER BY row_no ASC LIMIT 200",
      ) catch {
        _ => return Some((r, errs))
      }
      bind_str(es, 1, run_id)
      try {
        while es.step() {
          let em : Map[String, Json] = Map([])
          em["rowNo"] = Json::number(col_int(es, 0).to_double())
          em["sourceKey"] = Json::string(col_str(es, 1))
          em["error"] = Json::string(col_str(es, 2))
          errs.push(Json::object(em))
        }
      } catch {
        _ => ()
      }
      finish_stmt(es)
      Some((r, errs))
    }
  }
}

///|
/// Commit validated import run into a new Population version (refuses if any error rows exist unless strict=false).
pub fn Store::commit_population_import(
  self : Store,
  run_id : String,
  name : String,
  append_from_population_id : String,
  actor : AuthUser,
) -> PopulationRecord raise @plugin_kit.ApiFail {
  let (run, _) = match self.get_import_run(run_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("未找到导入批次")
  }
  if run.status == "committed" {
    match self.get_population(run.committed_entity_id) {
      Some(pop) => return pop
      None => raise @plugin_kit.Conflict("ALREADY_COMMITTED", "导入批次已提交")
    }
  }
  if run.error_rows > 0 {
    raise @plugin_kit.BadRequest(
      "IMPORT_HAS_ERRORS",
      "导入批次包含 \{run.error_rows} 条错误行，请修正后重新预检再提交",
    )
  }
  let rows_stmt = prepare_stmt(
    self.conn,
    "SELECT source_key, payload_json FROM import_rows WHERE run_id = ? AND status = 'valid' ORDER BY row_no ASC",
  )
  bind_str(rows_stmt, 1, run_id)
  let rows_in : Array[(String, Int64, String, String, String)] = []
  try {
    while rows_stmt.step() {
      let sk = col_str(rows_stmt, 0)
      let pjson = col_str(rows_stmt, 1)
      match parse_json_or_object(pjson) {
        Object(m) =>
          rows_in.push(
            (
              sk,
              json_i64(m, "amountMinor", 0L),
              json_str(m, "currency", "CNY"),
              json_str(m, "stratum", "常规采购"),
              pjson,
            ),
          )
        _ => ()
      }
    }
  } catch {
    _ => ()
  }
  finish_stmt(rows_stmt)

  let pop = self.import_population(
    run.project_id,
    name,
    rows_in,
    append_from_population_id,
    actor,
  )
  let up = prepare_stmt(
    self.conn,
    "UPDATE import_runs SET status = 'committed', committed_entity_id = ?, updated_at = ? WHERE id = ?",
  )
  bind_str(up, 1, pop.id)
  bind_str(up, 2, @plugin_kit.now_iso())
  bind_str(up, 3, run_id)
  step_and_finalize(up)
  pop
}

///|
/// Build formula-injection-safe CSV export (C4) strictly scoped to user permissions (AU-02).
pub fn Store::build_export_csv(
  self : Store,
  kind : String,
  project_id : String,
  user : AuthUser,
) -> (String, String) raise @plugin_kit.ApiFail {
  let buf = StringBuilder::new()
  // UTF-8 BOM for Excel compatibility
  buf.write_string("\u{feff}")
  if kind == "findings" {
    buf.write_string("项目编号,发现编号,标题,等级,事实状态,处置状态,被审责任人,风险接受,复开次数\n")
    let fds = self.list_findings(user, project_id=project_id)
    for f in fds {
      let cols = [
        safe_csv_cell(f.project_code),
        safe_csv_cell(f.code),
        safe_csv_cell(f.title),
        safe_csv_cell(f.severity),
        safe_csv_cell(f.fact_status),
        safe_csv_cell(f.status),
        safe_csv_cell(f.auditee_name),
        safe_csv_cell(if f.risk_accepted { "是" } else { "否" }),
        safe_csv_cell(f.reopen_count.to_string()),
      ]
      buf.write_string(cols.join(","))
      buf.write_char('\n')
    }
    return ("audit-findings-export.csv", buf.to_string())
  }
  if kind == "actions" {
    buf.write_string("发现编号,措施标题,类型,责任人,原期限,当前期限,是否延期,状态,验证时间\n")
    let fds = self.list_findings(user, project_id=project_id)
    for f in fds {
      for a in self.list_actions_for_finding(f.id) {
        let cols = [
          safe_csv_cell(f.code),
          safe_csv_cell(a.title),
          safe_csv_cell(a.action_type),
          safe_csv_cell(a.owner_name),
          safe_csv_cell(a.original_due),
          safe_csv_cell(a.current_due),
          safe_csv_cell(if a.current_due != a.original_due { "是" } else { "否" }),
          safe_csv_cell(a.status),
          safe_csv_cell(a.verified_at),
        ]
        buf.write_string(cols.join(","))
        buf.write_char('\n')
      }
    }
    return ("audit-actions-export.csv", buf.to_string())
  }
  if kind == "evidence_manifest" {
    let _ = self.get_project_for_user(project_id, user)
    buf.write_string("资料请求,样本编号,修订版,文件名,密级,SHA256,提交人,提交时间\n")
    let reqs = self.list_evidence_requests(user, project_id=project_id)
    for pair in reqs {
      for it in pair.1 {
        let cols = [
          safe_csv_cell(pair.0.title),
          safe_csv_cell(pair.0.sample_source_key),
          safe_csv_cell("v\{it.revision_no}"),
          safe_csv_cell(it.filename),
          safe_csv_cell(it.classification),
          safe_csv_cell(it.sha256),
          safe_csv_cell(it.submitted_by_name),
          safe_csv_cell(it.created_at),
        ]
        buf.write_string(cols.join(","))
        buf.write_char('\n')
      }
    }
    return ("audit-evidence-manifest.csv", buf.to_string())
  }
  // Default: population template
  buf.write_string("source_key,amount,currency,stratum,vendor,summary\n")
  buf.write_string("CG-0101,15000.00,CNY,中额采购,海岚示例供应商,采购付款示例行\n")
  ("audit-population-template.csv", buf.to_string())
}

///|
pub fn Store::workspace_storage_used_bytes(self : Store) -> Int64 {
  scalar_i64(self.conn, "SELECT COALESCE(SUM(size_bytes), 0) FROM files") catch {
    _ => 0L
  }
}

///|
pub fn Store::insert_file_record(
  self : Store,
  domain_id : String,
  storage_key : String,
  filename : String,
  mime_type : String,
  size_bytes : Int64,
  sha256 : String,
  classification : String,
  actor : AuthUser,
) -> FileRecord raise @plugin_kit.ApiFail {
  let used = self.workspace_storage_used_bytes()
  if used + size_bytes > WORKSPACE_QUOTA_BYTES {
    raise @plugin_kit.PayloadTooLarge("工作区附件配额（2 GB）已满，无法继续上传新附件")
  }
  let id = self.next_id("file")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO files (id, workspace_id, domain_id, storage_key, filename, mime_type, size_bytes, sha256, classification, uploaded_by, uploaded_by_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, domain_id)
  bind_str(stmt, 4, storage_key)
  bind_str(stmt, 5, filename)
  bind_str(stmt, 6, mime_type)
  bind_i64(stmt, 7, size_bytes)
  bind_str(stmt, 8, sha256)
  bind_str(stmt, 9, classification)
  bind_int(stmt, 10, actor.userid)
  bind_str(stmt, 11, actor.nickname)
  bind_str(stmt, 12, now)
  step_and_finalize(stmt)
  self.record_audit_event(
    domain_id,
    "file",
    id,
    actor.userid,
    actor.nickname,
    "file.upload",
    after_json="{\"filename\":\"\{filename}\",\"sizeBytes\":\{size_bytes},\"sha256\":\"\{sha256}\"}",
  )
  {
    id,
    workspace_id: DEFAULT_WORKSPACE_ID,
    domain_id,
    storage_key,
    filename,
    mime_type,
    size_bytes,
    sha256,
    classification,
    uploaded_by: actor.userid,
    uploaded_by_name: actor.nickname,
    created_at: now,
  }
}

///|
pub fn Store::get_file_record(self : Store, file_id : String) -> FileRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, workspace_id, domain_id, storage_key, filename, mime_type, size_bytes, sha256, classification, uploaded_by, uploaded_by_name, created_at FROM files WHERE id = ?",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, file_id)
  let mut res : FileRecord? = None
  try {
    if stmt.step() {
      res = Some({
        id: col_str(stmt, 0),
        workspace_id: col_str(stmt, 1),
        domain_id: col_str(stmt, 2),
        storage_key: col_str(stmt, 3),
        filename: col_str(stmt, 4),
        mime_type: col_str(stmt, 5),
        size_bytes: col_i64(stmt, 6),
        sha256: col_str(stmt, 7),
        classification: col_str(stmt, 8),
        uploaded_by: col_int(stmt, 9),
        uploaded_by_name: col_str(stmt, 10),
        created_at: col_str(stmt, 11),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  res
}

///|
pub fn Store::list_all_files(self : Store) -> Array[FileRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, workspace_id, domain_id, storage_key, filename, mime_type, size_bytes, sha256, classification, uploaded_by, uploaded_by_name, created_at FROM files ORDER BY created_at DESC",
  ) catch {
    _ => return []
  }
  let out : Array[FileRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        workspace_id: col_str(stmt, 1),
        domain_id: col_str(stmt, 2),
        storage_key: col_str(stmt, 3),
        filename: col_str(stmt, 4),
        mime_type: col_str(stmt, 5),
        size_bytes: col_i64(stmt, 6),
        sha256: col_str(stmt, 7),
        classification: col_str(stmt, 8),
        uploaded_by: col_int(stmt, 9),
        uploaded_by_name: col_str(stmt, 10),
        created_at: col_str(stmt, 11),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_audit_events(
  self : Store,
  limit~ : Int32 = 100,
) -> Array[AuditEventRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, entity_type, entity_id, actor_id, actor_name, action, before_json, after_json, reason, source, request_id, created_at FROM audit_events ORDER BY created_at DESC LIMIT ?",
  ) catch {
    _ => return []
  }
  bind_int(stmt, 1, limit)
  let out : Array[AuditEventRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        entity_type: col_str(stmt, 1),
        entity_id: col_str(stmt, 2),
        actor_id: col_int(stmt, 3),
        actor_name: col_str(stmt, 4),
        action: col_str(stmt, 5),
        before_json: col_str(stmt, 6),
        after_json: col_str(stmt, 7),
        reason: col_str(stmt, 8),
        source: col_str(stmt, 9),
        request_id: col_str(stmt, 10),
        created_at: col_str(stmt, 11),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_templates(self : Store) -> Array[TemplateRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT t.id, t.code, t.name, t.kind, COALESCE((SELECT MAX(v.version_no) FROM audit_template_versions v WHERE v.template_id = t.id), 0), COALESCE((SELECT v.content_json FROM audit_template_versions v WHERE v.template_id = t.id ORDER BY v.version_no DESC LIMIT 1), '{}'), t.created_at, t.updated_at FROM audit_templates t ORDER BY t.created_at DESC",
  ) catch {
    _ => return []
  }
  let out : Array[TemplateRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        code: col_str(stmt, 1),
        name: col_str(stmt, 2),
        kind: col_str(stmt, 3),
        latest_version_no: col_int(stmt, 4),
        content_json: col_str(stmt, 5),
        created_at: col_str(stmt, 6),
        updated_at: col_str(stmt, 7),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_template(
  self : Store,
  code : String,
  name : String,
  kind : String,
  content_json : String,
  actor : AuthUser,
) -> TemplateRecord raise @plugin_kit.ApiFail {
  if !actor.can_manage_settings() {
    raise @plugin_kit.Forbidden("仅管理员或内审负责人可管理审计程序模板")
  }
  let c = code.trim().to_owned()
  let n = name.trim().to_owned()
  if c == "" || n == "" {
    raise @plugin_kit.BadRequest("FIELDS_REQUIRED", "模板编码与名称不能为空")
  }
  let id = self.next_id("tpl")
  let vid = self.next_id("tplv")
  let now = @plugin_kit.now_iso()
  let k = if kind.trim().to_owned() == "" { "program" } else { kind.trim().to_owned() }
  let content = if content_json.trim().to_owned() == "" { "{}" } else { content_json }
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ts = prepare_stmt(
      self.conn,
      "INSERT INTO audit_templates (id, workspace_id, domain_id, code, name, kind, created_at, updated_at) VALUES (?, ?, '*', ?, ?, ?, ?, ?)",
    )
    bind_str(ts, 1, id)
    bind_str(ts, 2, DEFAULT_WORKSPACE_ID)
    bind_str(ts, 3, c)
    bind_str(ts, 4, n)
    bind_str(ts, 5, k)
    bind_str(ts, 6, now)
    bind_str(ts, 7, now)
    step_and_finalize(ts)

    let vs = prepare_stmt(
      self.conn,
      "INSERT INTO audit_template_versions (id, template_id, version_no, content_json, created_by, created_at) VALUES (?, ?, 1, ?, ?, ?)",
    )
    bind_str(vs, 1, vid)
    bind_str(vs, 2, id)
    bind_str(vs, 3, content)
    bind_int(vs, 4, actor.userid)
    bind_str(vs, 5, now)
    step_and_finalize(vs)
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  {
    id,
    code: c,
    name: n,
    kind: k,
    latest_version_no: 1,
    content_json: content,
    created_at: now,
    updated_at: now,
  }
}

///|
pub fn Store::create_template_version(
  self : Store,
  template_id : String,
  content_json : String,
  actor : AuthUser,
) -> Int32 raise @plugin_kit.ApiFail {
  if !actor.can_manage_settings() {
    raise @plugin_kit.Forbidden("仅管理员或内审负责人可发布模板新版本")
  }
  let vq = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(version_no), 0) FROM audit_template_versions WHERE template_id = ?",
  )
  bind_str(vq, 1, template_id)
  let mut max_v : Int32 = 0
  try {
    if vq.step() {
      max_v = col_int(vq, 0)
    }
  } catch {
    _ => ()
  }
  finish_stmt(vq)
  let next_v = max_v + 1
  let now = @plugin_kit.now_iso()
  let vs = prepare_stmt(
    self.conn,
    "INSERT INTO audit_template_versions (id, template_id, version_no, content_json, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  )
  bind_str(vs, 1, self.next_id("tplv"))
  bind_str(vs, 2, template_id)
  bind_int(vs, 3, next_v)
  bind_str(vs, 4, if content_json == "" { "{}" } else { content_json })
  bind_int(vs, 5, actor.userid)
  bind_str(vs, 6, now)
  step_and_finalize(vs)
  next_v
}

///|
pub fn Store::create_job(
  self : Store,
  kind : String,
  status : String,
  dedupe_key : String,
  result_json : String,
  actor_id : Int32,
) -> JobRecord raise @plugin_kit.ApiFail {
  let id = self.next_id("job")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO jobs (id, workspace_id, domain_id, kind, status, dedupe_key, payload_json, result_json, error_msg, attempts, lease_until, created_by, created_at, updated_at) VALUES (?, ?, 'internal_audit', ?, ?, ?, '{}', ?, '', 1, '', ?, ?, ?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, kind)
  bind_str(stmt, 4, status)
  bind_str(stmt, 5, dedupe_key)
  bind_str(stmt, 6, result_json)
  bind_int(stmt, 7, actor_id)
  bind_str(stmt, 8, now)
  bind_str(stmt, 9, now)
  step_and_finalize(stmt)
  {
    id,
    kind,
    status,
    dedupe_key,
    result_json,
    error_msg: "",
    attempts: 1,
    created_by: actor_id,
    created_at: now,
    updated_at: now,
  }
}

///|
pub fn Store::get_job(self : Store, job_id : String) -> JobRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, kind, status, dedupe_key, result_json, error_msg, attempts, created_by, created_at, updated_at FROM jobs WHERE id = ?",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, job_id)
  let mut res : JobRecord? = None
  try {
    if stmt.step() {
      res = Some({
        id: col_str(stmt, 0),
        kind: col_str(stmt, 1),
        status: col_str(stmt, 2),
        dedupe_key: col_str(stmt, 3),
        result_json: col_str(stmt, 4),
        error_msg: col_str(stmt, 5),
        attempts: col_int(stmt, 6),
        created_by: col_int(stmt, 7),
        created_at: col_str(stmt, 8),
        updated_at: col_str(stmt, 9),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  res
}

///|
pub fn Store::record_task_link(
  self : Store,
  entity_type : String,
  entity_id : String,
  host_task_id : Int32,
  title : String,
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  if host_task_id <= 0 {
    raise @plugin_kit.BadRequest("INVALID_TASK_ID", "仅在获得宿主真实任务 ID 后方可建立关联")
  }
  let id = self.next_id("tl")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO task_links (id, workspace_id, domain_id, entity_type, entity_id, host_task_id, title, created_by, created_at) VALUES (?, ?, 'internal_audit', ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, entity_type)
  bind_str(stmt, 4, entity_id)
  bind_int(stmt, 5, host_task_id)
  bind_str(stmt, 6, title)
  bind_int(stmt, 7, actor.userid)
  bind_str(stmt, 8, now)
  step_and_finalize(stmt)
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(id)
  m["entityType"] = Json::string(entity_type)
  m["entityId"] = Json::string(entity_id)
  m["hostTaskId"] = Json::number(host_task_id.to_double())
  m["title"] = Json::string(title)
  m["createdAt"] = Json::string(now)
  Json::object(m)
}
