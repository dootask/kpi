///|
/// Core business operations (Part 1):
/// Role bindings, Plans, Projects, Program Versions, Populations, Sample Sets,
/// Evidence Requests/Revisions, and Workpapers with strict separation of duties.

///|
pub fn Store::get_user_role_bindings(
  self : Store,
  userid : Int32,
) -> Array[RoleBindingRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, workspace_id, domain_id, userid, nickname, role, active, created_at FROM role_bindings WHERE userid = ? ORDER BY created_at ASC",
  ) catch {
    _ => return []
  }
  bind_int(stmt, 1, userid)
  let out : Array[RoleBindingRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        workspace_id: col_str(stmt, 1),
        domain_id: col_str(stmt, 2),
        userid: col_int(stmt, 3),
        nickname: col_str(stmt, 4),
        role: col_str(stmt, 5),
        active: col_bool(stmt, 6),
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
pub fn Store::list_role_bindings(self : Store) -> Array[RoleBindingRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, workspace_id, domain_id, userid, nickname, role, active, created_at FROM role_bindings ORDER BY userid ASC, role ASC",
  ) catch {
    _ => return []
  }
  let out : Array[RoleBindingRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        workspace_id: col_str(stmt, 1),
        domain_id: col_str(stmt, 2),
        userid: col_int(stmt, 3),
        nickname: col_str(stmt, 4),
        role: col_str(stmt, 5),
        active: col_bool(stmt, 6),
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
pub fn Store::upsert_role_binding(
  self : Store,
  userid : Int32,
  nickname : String,
  role : String,
  domain_id : String,
  active : Bool,
  actor : AuthUser,
) -> RoleBindingRecord raise @plugin_kit.ApiFail {
  if !actor.can_manage_settings() {
    raise @plugin_kit.Forbidden("仅管理员或内审负责人可配置角色授权")
  }
  if userid <= 0 {
    raise @plugin_kit.BadRequest("INVALID_USER", "请选择有效成员")
  }
  let valid_roles = [
    "audit_admin", "audit_head", "lead_auditor", "auditor", "reviewer", "risk_acceptor",
    "auditee",
  ]
  if !valid_roles.contains(role) {
    raise @plugin_kit.BadRequest("INVALID_ROLE", "不支持的角色类型: \{role}")
  }
  let dom = if domain_id.trim().to_owned() == "" {
    "internal_audit"
  } else {
    domain_id.trim().to_owned()
  }
  let now = @plugin_kit.now_iso()
  let id = self.next_id("rb")
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO role_bindings (id, workspace_id, domain_id, userid, nickname, role, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(workspace_id, domain_id, userid, role) DO UPDATE SET nickname = excluded.nickname, active = excluded.active, updated_at = excluded.updated_at",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, dom)
  bind_int(stmt, 4, userid)
  bind_str(stmt, 5, if nickname == "" { "成员#\{userid}" } else { nickname })
  bind_str(stmt, 6, role)
  bind_bool(stmt, 7, active)
  bind_str(stmt, 8, now)
  bind_str(stmt, 9, now)
  step_and_finalize(stmt)
  self.record_audit_event(
    dom,
    "role_binding",
    "\{userid}:\{role}",
    actor.userid,
    actor.nickname,
    "role.upsert",
    after_json="{\"userid\":\{userid},\"role\":\"\{role}\",\"domain\":\"\{dom}\",\"active\":\{active}}",
  )
  {
    id,
    workspace_id: DEFAULT_WORKSPACE_ID,
    domain_id: dom,
    userid,
    nickname: if nickname == "" { "成员#\{userid}" } else { nickname },
    role,
    active,
    created_at: now,
  }
}

///|
pub fn Store::delete_role_binding(
  self : Store,
  id : String,
  actor : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  if !actor.can_manage_settings() {
    raise @plugin_kit.Forbidden("仅管理员或内审负责人可移除角色授权")
  }
  let stmt = prepare_stmt(self.conn, "DELETE FROM role_bindings WHERE id = ?")
  bind_str(stmt, 1, id)
  step_and_finalize(stmt)
  self.record_audit_event(
    "internal_audit",
    "role_binding",
    id,
    actor.userid,
    actor.nickname,
    "role.delete",
  )
}

///|
pub fn Store::list_plans(self : Store) -> Array[AuditPlanRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, workspace_id, domain_id, year, title, owner_id, owner_name, status, budget_hours, original_end_date, current_end_date, adjustment_reason, row_version, created_at, updated_at FROM audit_plans ORDER BY year DESC, created_at DESC",
  ) catch {
    _ => return []
  }
  let out : Array[AuditPlanRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        workspace_id: col_str(stmt, 1),
        domain_id: col_str(stmt, 2),
        year: col_int(stmt, 3),
        title: col_str(stmt, 4),
        owner_id: col_int(stmt, 5),
        owner_name: col_str(stmt, 6),
        status: col_str(stmt, 7),
        budget_hours: col_int(stmt, 8),
        original_end_date: col_str(stmt, 9),
        current_end_date: col_str(stmt, 10),
        adjustment_reason: col_str(stmt, 11),
        row_version: col_int(stmt, 12),
        created_at: col_str(stmt, 13),
        updated_at: col_str(stmt, 14),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_plan(
  self : Store,
  year : Int32,
  title : String,
  budget_hours : Int32,
  end_date : String,
  actor : AuthUser,
) -> AuditPlanRecord raise @plugin_kit.ApiFail {
  if !actor.can_lead_project() {
    raise @plugin_kit.Forbidden("仅内审负责人或主审可创建年度计划")
  }
  let t = title.trim().to_owned()
  if t == "" {
    raise @plugin_kit.BadRequest("TITLE_REQUIRED", "计划名称不能为空")
  }
  let id = self.next_id("plan")
  let now = @plugin_kit.now_iso()
  let y = if year <= 2000 { 2027 } else { year }
  let ed = if end_date.trim().to_owned() == "" {
    "\{y}-12-20"
  } else {
    end_date.trim().to_owned()
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO audit_plans (id, workspace_id, domain_id, year, title, owner_id, owner_name, status, budget_hours, original_end_date, current_end_date, adjustment_reason, row_version, created_at, updated_at) VALUES (?, ?, 'internal_audit', ?, ?, ?, ?, 'active', ?, ?, ?, '', 1, ?, ?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_int(stmt, 3, y)
  bind_str(stmt, 4, t)
  bind_int(stmt, 5, actor.userid)
  bind_str(stmt, 6, actor.nickname)
  bind_int(stmt, 7, if budget_hours < 0 { 0 } else { budget_hours })
  bind_str(stmt, 8, ed)
  bind_str(stmt, 9, ed)
  bind_str(stmt, 10, now)
  bind_str(stmt, 11, now)
  step_and_finalize(stmt)
  self.record_audit_event(
    "internal_audit",
    "audit_plan",
    id,
    actor.userid,
    actor.nickname,
    "plan.create",
    after_json="{\"year\":\{y},\"title\":\"\{t}\"}",
  )
  {
    id,
    workspace_id: DEFAULT_WORKSPACE_ID,
    domain_id: "internal_audit",
    year: y,
    title: t,
    owner_id: actor.userid,
    owner_name: actor.nickname,
    status: "active",
    budget_hours: if budget_hours < 0 { 0 } else { budget_hours },
    original_end_date: ed,
    current_end_date: ed,
    adjustment_reason: "",
    row_version: 1,
    created_at: now,
    updated_at: now,
  }
}

///|
fn scan_project(stmt : @sqlite3.Statement) -> AuditProjectRecord {
  {
    id: col_str(stmt, 0),
    workspace_id: col_str(stmt, 1),
    domain_id: col_str(stmt, 2),
    plan_id: col_str(stmt, 3),
    code: col_str(stmt, 4),
    name: col_str(stmt, 5),
    theme: col_str(stmt, 6),
    department: col_str(stmt, 7),
    risk_level: col_str(stmt, 8),
    scope_json: col_str(stmt, 9),
    conflict_user_ids_json: col_str(stmt, 10),
    budget_hours: col_int(stmt, 11),
    lead_id: col_int(stmt, 12),
    lead_name: col_str(stmt, 13),
    reviewer_id: col_int(stmt, 14),
    reviewer_name: col_str(stmt, 15),
    original_due_date: col_str(stmt, 16),
    due_date: col_str(stmt, 17),
    status: col_str(stmt, 18),
    abort_reason: col_str(stmt, 19),
    row_version: col_int(stmt, 20),
    created_at: col_str(stmt, 21),
    updated_at: col_str(stmt, 22),
  }
}

///|
pub fn Store::project_allowed_actions(
  self : Store,
  p : AuditProjectRecord,
  user : AuthUser,
) -> Array[String] {
  let _ = self
  let out : Array[String] = []
  if !user.can_access_audit_workspace() {
    return out
  }
  match p.status {
    "draft" => {
      if user.can_lead_project() {
        out.push("update")
        out.push("delete_draft")
      }
      if user.can_approve_project() {
        out.push("approve")
      }
      if user.can_lead_project() {
        out.push("abort")
      }
    }
    "approved" => {
      if user.can_lead_project() {
        out.push("start")
        out.push("abort")
      }
    }
    "fieldwork" => {
      if user.can_lead_project() {
        out.push("import_population")
        out.push("sample")
        out.push("create_evidence_request")
        out.push("create_workpaper")
        out.push("create_finding")
        out.push("preview_report")
        out.push("abort")
      }
      if user.can_review() && user.userid != p.lead_id {
        out.push("release_report")
      }
    }
    "review" => {
      if user.can_lead_project() {
        out.push("preview_report")
        out.push("abort")
      }
      if user.can_review() && user.userid != p.lead_id {
        out.push("release_report")
      }
    }
    "reported" | "followup" => {
      if user.can_lead_project() {
        out.push("preview_report")
        out.push("close")
      }
      if user.can_review() && user.userid != p.lead_id {
        out.push("release_report")
      }
    }
    _ => ()
  }
  if user.can_manage_settings() && p.status != "closed" && p.status != "aborted" {
    out.push("handover")
  }
  out
}

///|
pub fn Store::can_user_view_project(
  self : Store,
  p : AuditProjectRecord,
  user : AuthUser,
) -> Bool {
  let _ = self
  if !user.active {
    return false
  }
  // System admin WITHOUT audit role cannot inspect audit project workpapers/details (C2)
  if !user.can_access_audit_workspace() {
    return false
  }
  if user.domain_id == "*" || user.domain_id == "internal_audit" ||
    user.domain_id == "" || user.domain_id == p.domain_id {
    return true
  }
  p.lead_id == user.userid || p.reviewer_id == user.userid
}

///|
pub fn Store::list_projects(
  self : Store,
  user : AuthUser,
  status_filter~ : String = "",
  year_filter~ : Int32 = 0,
  keyword~ : String = "",
) -> Array[AuditProjectRecord] {
  if !user.can_access_audit_workspace() {
    return []
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT p.id, p.workspace_id, p.domain_id, COALESCE(p.plan_id,''), p.code, p.name, p.theme, p.department, p.risk_level, p.scope_json, p.conflict_user_ids_json, p.budget_hours, p.lead_id, p.lead_name, p.reviewer_id, p.reviewer_name, p.original_due_date, p.due_date, p.status, p.abort_reason, p.row_version, p.created_at, p.updated_at FROM audit_projects p LEFT JOIN audit_plans pl ON pl.id = p.plan_id ORDER BY p.created_at DESC",
  ) catch {
    _ => return []
  }
  let kw = keyword.trim().to_owned().to_lower()
  let out : Array[AuditProjectRecord] = []
  try {
    while stmt.step() {
      let rec = scan_project(stmt)
      if !self.can_user_view_project(rec, user) {
        continue
      }
      if status_filter != "" && status_filter != "all" && rec.status != status_filter {
        continue
      }
      if year_filter > 0 {
        if !rec.code.contains(year_filter.to_string()) &&
          !rec.due_date.has_prefix(year_filter.to_string()) {
          continue
        }
      }
      if kw != "" {
        let hay = "\{rec.code} \{rec.name} \{rec.theme} \{rec.department} \{rec.lead_name}".to_lower()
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
pub fn Store::get_project_raw(
  self : Store,
  project_id : String,
) -> AuditProjectRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, workspace_id, domain_id, COALESCE(plan_id,''), code, name, theme, department, risk_level, scope_json, conflict_user_ids_json, budget_hours, lead_id, lead_name, reviewer_id, reviewer_name, original_due_date, due_date, status, abort_reason, row_version, created_at, updated_at FROM audit_projects WHERE id = ?",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, project_id)
  let mut res : AuditProjectRecord? = None
  try {
    if stmt.step() {
      res = Some(scan_project(stmt))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  res
}

///|
pub fn Store::get_project_for_user(
  self : Store,
  project_id : String,
  user : AuthUser,
) -> AuditProjectRecord raise @plugin_kit.ApiFail {
  match self.get_project_raw(project_id) {
    None => raise @plugin_kit.NotFound("未找到对应的审计项目")
    Some(p) => {
      if !self.can_user_view_project(p, user) {
        // C5: unauthorized object returns neutral 404
        raise @plugin_kit.NotFound("未找到对应的审计项目")
      }
      p
    }
  }
}

///|
pub fn Store::create_project_draft(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
) -> AuditProjectRecord raise @plugin_kit.ApiFail {
  if !actor.can_lead_project() {
    raise @plugin_kit.Forbidden("无权创建审计项目草稿")
  }
  let code = json_str(body, "code", "").trim().to_owned()
  let name = json_str(body, "name", "").trim().to_owned()
  if code == "" || name == "" {
    raise @plugin_kit.BadRequest("FIELDS_REQUIRED", "项目编号与项目名称不能为空")
  }
  let theme = json_str(body, "theme", "")
  let department = json_str(body, "department", "")
  let domain_id = {
    let d = json_str(body, "domainId", "").trim().to_owned()
    if d == "" { "procurement" } else { d }
  }
  let plan_id = json_str(body, "planId", "plan-2027")
  let risk_level = {
    let r = json_str(body, "riskLevel", "medium")
    if r == "low" || r == "medium" || r == "high" || r == "critical" {
      r
    } else {
      "medium"
    }
  }
  let budget_hours = json_int(body, "budgetHours", 80)
  let due_date = {
    let d = json_str(body, "dueDate", "").trim().to_owned()
    if d == "" { "2027-06-30" } else { d }
  }
  let lead_id = {
    let lid = json_int(body, "leadId", 0)
    if lid > 0 { lid } else { actor.userid }
  }
  let lead_name = {
    let ln = json_str(body, "leadName", "").trim().to_owned()
    if ln != "" { ln } else { actor.nickname }
  }
  let reviewer_id = json_int(body, "reviewerId", 0)
  let reviewer_name = json_str(body, "reviewerName", "")
  let conflicts = json_int_array(body, "conflictUserIds")
  if reviewer_id > 0 && conflicts.contains(reviewer_id) {
    raise @plugin_kit.BadRequest(
      "CONFLICT_OF_INTEREST",
      "回避声明中的利益冲突人员不得指定为独立复核人",
    )
  }
  let scope_json = match body.get("scope") {
    Some(j) => j.stringify()
    None => "{\"entity\":\"海岚精密制造\",\"controls\":[]}"
  }
  let conflicts_json = Json::array(
    conflicts.map(fn(uid) { Json::number(uid.to_double()) }),
  ).stringify()

  // Check duplicate code
  let dup = prepare_stmt(
    self.conn,
    "SELECT id FROM audit_projects WHERE workspace_id = ? AND code = ?",
  )
  bind_str(dup, 1, DEFAULT_WORKSPACE_ID)
  bind_str(dup, 2, code)
  let mut exists = false
  try {
    if dup.step() {
      exists = true
    }
  } catch {
    _ => ()
  }
  finish_stmt(dup)
  if exists {
    raise @plugin_kit.Conflict("DUPLICATE_PROJECT_CODE", "项目编号 '\{code}' 已存在")
  }

  let id = self.next_id("prj")
  let now = @plugin_kit.now_iso()
  let effective_plan = if plan_id != "" {
    let chk = prepare_stmt(self.conn, "SELECT id FROM audit_plans WHERE id = ?")
    bind_str(chk, 1, plan_id)
    let mut ok = false
    try {
      if chk.step() {
        ok = true
      }
    } catch {
      _ => ()
    }
    finish_stmt(chk)
    if ok { plan_id } else { "" }
  } else {
    ""
  }

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO audit_projects (id, workspace_id, domain_id, plan_id, code, name, theme, department, risk_level, scope_json, conflict_user_ids_json, budget_hours, lead_id, lead_name, reviewer_id, reviewer_name, original_due_date, due_date, status, abort_reason, row_version, created_at, updated_at) VALUES (?, ?, ?, NULLIF(?, ''), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', '', 1, ?, ?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, domain_id)
  bind_str(stmt, 4, effective_plan)
  bind_str(stmt, 5, code)
  bind_str(stmt, 6, name)
  bind_str(stmt, 7, theme)
  bind_str(stmt, 8, department)
  bind_str(stmt, 9, risk_level)
  bind_str(stmt, 10, scope_json)
  bind_str(stmt, 11, conflicts_json)
  bind_int(stmt, 12, budget_hours)
  bind_int(stmt, 13, lead_id)
  bind_str(stmt, 14, lead_name)
  bind_int(stmt, 15, reviewer_id)
  bind_str(stmt, 16, reviewer_name)
  bind_str(stmt, 17, due_date)
  bind_str(stmt, 18, due_date)
  bind_str(stmt, 19, now)
  bind_str(stmt, 20, now)
  step_and_finalize(stmt)

  self.record_audit_event(
    domain_id,
    "audit_project",
    id,
    actor.userid,
    actor.nickname,
    "project.create_draft",
    after_json="{\"code\":\"\{code}\",\"status\":\"draft\"}",
  )
  self.get_project_raw(id).unwrap()
}

///|
pub fn Store::update_project_draft(
  self : Store,
  project_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> AuditProjectRecord raise @plugin_kit.ApiFail {
  let p = self.get_project_for_user(project_id, actor)
  if !actor.can_lead_project() {
    raise @plugin_kit.Forbidden("无权编辑审计项目草稿")
  }
  if p.status != "draft" {
    raise @plugin_kit.Conflict("PROJECT_NOT_DRAFT", "仅未批准草稿状态允许直接修改")
  }
  let expected_ver = json_int(body, "expectedVersion", 0)
  if expected_ver > 0 && expected_ver != p.row_version {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "项目已被他人更新，请刷新后重试")
  }
  let name = {
    let n = json_str(body, "name", "").trim().to_owned()
    if n == "" { p.name } else { n }
  }
  let theme = match body.get("theme") {
    Some(String(s)) => s
    _ => p.theme
  }
  let department = match body.get("department") {
    Some(String(s)) => s
    _ => p.department
  }
  let risk_level = match body.get("riskLevel") {
    Some(String(s)) if s == "low" || s == "medium" || s == "high" || s == "critical" =>
      s
    _ => p.risk_level
  }
  let budget_hours = match body.get("budgetHours") {
    Some(_) => json_int(body, "budgetHours", p.budget_hours)
    None => p.budget_hours
  }
  let due_date = match body.get("dueDate") {
    Some(String(s)) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => p.due_date
  }
  let scope_json = match body.get("scope") {
    Some(j) => j.stringify()
    None => p.scope_json
  }
  let conflicts_json = match body.get("conflictUserIds") {
    Some(_) =>
      Json::array(
        json_int_array(body, "conflictUserIds").map(fn(uid) {
          Json::number(uid.to_double())
        }),
      ).stringify()
    None => p.conflict_user_ids_json
  }
  let reviewer_id = match body.get("reviewerId") {
    Some(_) => json_int(body, "reviewerId", p.reviewer_id)
    None => p.reviewer_id
  }
  let reviewer_name = match body.get("reviewerName") {
    Some(String(s)) => s
    _ => p.reviewer_name
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE audit_projects SET name = ?, theme = ?, department = ?, risk_level = ?, scope_json = ?, conflict_user_ids_json = ?, budget_hours = ?, reviewer_id = ?, reviewer_name = ?, due_date = ?, row_version = row_version + 1, updated_at = ? WHERE id = ? AND row_version = ?",
  )
  bind_str(stmt, 1, name)
  bind_str(stmt, 2, theme)
  bind_str(stmt, 3, department)
  bind_str(stmt, 4, risk_level)
  bind_str(stmt, 5, scope_json)
  bind_str(stmt, 6, conflicts_json)
  bind_int(stmt, 7, budget_hours)
  bind_int(stmt, 8, reviewer_id)
  bind_str(stmt, 9, reviewer_name)
  bind_str(stmt, 10, due_date)
  bind_str(stmt, 11, now)
  bind_str(stmt, 12, project_id)
  bind_int(stmt, 13, p.row_version)
  step_and_finalize(stmt)
  self.record_audit_event(
    p.domain_id,
    "audit_project",
    project_id,
    actor.userid,
    actor.nickname,
    "project.update_draft",
  )
  self.get_project_raw(project_id).unwrap()
}

///|
pub fn Store::approve_project(
  self : Store,
  project_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> AuditProjectRecord raise @plugin_kit.ApiFail {
  let p = self.get_project_for_user(project_id, actor)
  if !actor.can_approve_project() {
    raise @plugin_kit.Forbidden("仅内审负责人可核准立项")
  }
  if p.status != "draft" {
    raise @plugin_kit.Conflict("INVALID_TRANSITION", "仅草稿状态项目可核准立项")
  }
  let expected_ver = json_int(body, "expectedVersion", 0)
  if expected_ver > 0 && expected_ver != p.row_version {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "项目版本冲突，请刷新后重试")
  }
  let reviewer_id = {
    let r = json_int(body, "reviewerId", 0)
    if r > 0 { r } else { p.reviewer_id }
  }
  let reviewer_name = {
    let rn = json_str(body, "reviewerName", "").trim().to_owned()
    if rn != "" { rn } else { p.reviewer_name }
  }
  if reviewer_id <= 0 {
    raise @plugin_kit.BadRequest("REVIEWER_REQUIRED", "核准立项必须指定独立复核人")
  }
  if reviewer_id == p.lead_id {
    raise @plugin_kit.Forbidden("SELF_REVIEW_FORBIDDEN: 项目主审与独立复核人不得为同一人")
  }
  let conflicts = parse_int_array_json(p.conflict_user_ids_json)
  if conflicts.contains(reviewer_id) {
    raise @plugin_kit.Forbidden("CONFLICT_OF_INTEREST: 回避声明中的冲突人员不可担任最终独立复核人")
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE audit_projects SET reviewer_id = ?, reviewer_name = ?, status = 'approved', row_version = row_version + 1, updated_at = ? WHERE id = ? AND row_version = ?",
  )
  bind_int(stmt, 1, reviewer_id)
  bind_str(stmt, 2, reviewer_name)
  bind_str(stmt, 3, now)
  bind_str(stmt, 4, project_id)
  bind_int(stmt, 5, p.row_version)
  step_and_finalize(stmt)
  self.record_audit_event(
    p.domain_id,
    "audit_project",
    project_id,
    actor.userid,
    actor.nickname,
    "project.approve",
    before_json="{\"status\":\"draft\"}",
    after_json="{\"status\":\"approved\",\"reviewerId\":\{reviewer_id}}",
  )
  self.get_project_raw(project_id).unwrap()
}

///|
pub fn Store::start_fieldwork(
  self : Store,
  project_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> (AuditProjectRecord, ProgramVersionRecord) raise @plugin_kit.ApiFail {
  let p = self.get_project_for_user(project_id, actor)
  if !actor.can_lead_project() {
    raise @plugin_kit.Forbidden("仅内审负责人或主审可启动外勤并冻结审计程序")
  }
  if p.status != "approved" {
    raise @plugin_kit.Conflict("INVALID_TRANSITION", "仅已核准立项的项目可启动外勤")
  }
  let now = @plugin_kit.now_iso()
  let title = {
    let t = json_str(body, "programTitle", "").trim().to_owned()
    if t == "" { "\{p.name} 标准审计程序 v1" } else { t }
  }
  let criteria_json = match body.get("criteria") {
    Some(j) => j.stringify()
    None => "[\"内部控制标准程序与抽样核验准则\"]"
  }
  let ver_no = (scalar_i64(
      self.conn,
      "SELECT COALESCE(MAX(version_no), 0) FROM audit_program_versions WHERE project_id = '\{project_id}'",
    ) + 1L).to_int()
  let prog_id = self.next_id("prog")
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ps = prepare_stmt(
      self.conn,
      "INSERT INTO audit_program_versions (id, workspace_id, domain_id, project_id, version_no, title, criteria_json, frozen_at, frozen_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(ps, 1, prog_id)
    bind_str(ps, 2, DEFAULT_WORKSPACE_ID)
    bind_str(ps, 3, p.domain_id)
    bind_str(ps, 4, project_id)
    bind_int(ps, 5, ver_no)
    bind_str(ps, 6, title)
    bind_str(ps, 7, criteria_json)
    bind_str(ps, 8, now)
    bind_int(ps, 9, actor.userid)
    bind_str(ps, 10, now)
    step_and_finalize(ps)

    let up = prepare_stmt(
      self.conn,
      "UPDATE audit_projects SET status = 'fieldwork', row_version = row_version + 1, updated_at = ? WHERE id = ?",
    )
    bind_str(up, 1, now)
    bind_str(up, 2, project_id)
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
    "audit_project",
    project_id,
    actor.userid,
    actor.nickname,
    "project.start_fieldwork",
    before_json="{\"status\":\"approved\"}",
    after_json="{\"status\":\"fieldwork\",\"programVersion\":\{ver_no}}",
  )
  let prog : ProgramVersionRecord = {
    id: prog_id,
    project_id,
    version_no: ver_no,
    title,
    criteria_json,
    frozen_at: now,
    frozen_by: actor.userid,
    created_at: now,
  }
  (self.get_project_raw(project_id).unwrap(), prog)
}

///|
pub fn Store::list_program_versions(
  self : Store,
  project_id : String,
) -> Array[ProgramVersionRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, project_id, version_no, title, criteria_json, frozen_at, frozen_by, created_at FROM audit_program_versions WHERE project_id = ? ORDER BY version_no DESC",
  ) catch {
    _ => return []
  }
  bind_str(stmt, 1, project_id)
  let out : Array[ProgramVersionRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        project_id: col_str(stmt, 1),
        version_no: col_int(stmt, 2),
        title: col_str(stmt, 3),
        criteria_json: col_str(stmt, 4),
        frozen_at: col_str(stmt, 5),
        frozen_by: col_int(stmt, 6),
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
pub fn Store::list_populations(
  self : Store,
  project_id : String,
) -> Array[PopulationRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, project_id, version_no, name, row_count, totals_by_currency_json, total_minor, currency, digest, created_by, created_at FROM populations WHERE project_id = ? ORDER BY version_no DESC",
  ) catch {
    _ => return []
  }
  bind_str(stmt, 1, project_id)
  let out : Array[PopulationRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        project_id: col_str(stmt, 1),
        version_no: col_int(stmt, 2),
        name: col_str(stmt, 3),
        row_count: col_int(stmt, 4),
        totals_by_currency_json: col_str(stmt, 5),
        total_minor: col_i64(stmt, 6),
        currency: col_str(stmt, 7),
        digest: col_str(stmt, 8),
        created_by: col_int(stmt, 9),
        created_at: col_str(stmt, 10),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::get_population(
  self : Store,
  population_id : String,
) -> PopulationRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, project_id, version_no, name, row_count, totals_by_currency_json, total_minor, currency, digest, created_by, created_at FROM populations WHERE id = ?",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, population_id)
  let mut out : PopulationRecord? = None
  try {
    if stmt.step() {
      out = Some({
        id: col_str(stmt, 0),
        project_id: col_str(stmt, 1),
        version_no: col_int(stmt, 2),
        name: col_str(stmt, 3),
        row_count: col_int(stmt, 4),
        totals_by_currency_json: col_str(stmt, 5),
        total_minor: col_i64(stmt, 6),
        currency: col_str(stmt, 7),
        digest: col_str(stmt, 8),
        created_by: col_int(stmt, 9),
        created_at: col_str(stmt, 10),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_population_rows(
  self : Store,
  population_id : String,
) -> Array[PopulationRowRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, population_id, source_key, amount_minor, currency, stratum, payload_json FROM population_rows WHERE population_id = ? ORDER BY source_key ASC",
  ) catch {
    _ => return []
  }
  bind_str(stmt, 1, population_id)
  let out : Array[PopulationRowRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        population_id: col_str(stmt, 1),
        source_key: col_str(stmt, 2),
        amount_minor: col_i64(stmt, 3),
        currency: col_str(stmt, 4),
        stratum: col_str(stmt, 5),
        payload_json: col_str(stmt, 6),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
/// Import a new immutable population version snapshot (never mutates earlier versions).
/// If `appendFromPopulationId` is supplied, copies prior rows + appends new rows into version N+1.
pub fn Store::import_population(
  self : Store,
  project_id : String,
  name : String,
  rows_input : Array[(String, Int64, String, String, String)],
  append_from_population_id : String,
  actor : AuthUser,
) -> PopulationRecord raise @plugin_kit.ApiFail {
  let p = self.get_project_for_user(project_id, actor)
  if !actor.can_perform_workpaper() {
    raise @plugin_kit.Forbidden("无权导入审计总体快照")
  }
  let combined : Array[PopulationRowRecord] = []
  let seen_keys : Map[String, Bool] = Map([])
  let pop_id = self.next_id("pop")

  if append_from_population_id != "" {
    let base_rows = self.list_population_rows(append_from_population_id)
    for r in base_rows {
      seen_keys[r.source_key] = true
      combined.push({
        id: self.next_id("pr"),
        population_id: pop_id,
        source_key: r.source_key,
        amount_minor: r.amount_minor,
        currency: r.currency,
        stratum: r.stratum,
        payload_json: r.payload_json,
      })
    }
  }

  for item in rows_input {
    let sk = item.0.trim().to_owned()
    if sk == "" {
      raise @plugin_kit.BadRequest("EMPTY_SOURCE_KEY", "总体明细中存在空的来源键")
    }
    if seen_keys.get(sk).unwrap_or(false) {
      raise @plugin_kit.BadRequest(
        "DUPLICATE_SOURCE_KEY",
        "总体中存在重复来源键: \{sk}",
      )
    }
    seen_keys[sk] = true
    let cur = if item.2.trim().to_owned() == "" {
      "CNY"
    } else {
      item.2.trim().to_owned().to_upper()
    }
    let st = if item.3.trim().to_owned() == "" {
      "常规采购"
    } else {
      item.3.trim().to_owned()
    }
    combined.push({
      id: self.next_id("pr"),
      population_id: pop_id,
      source_key: sk,
      amount_minor: item.1,
      currency: cur,
      stratum: st,
      payload_json: if item.4 == "" { "{}" } else { item.4 },
    })
  }
  if combined.length() == 0 {
    raise @plugin_kit.BadRequest("EMPTY_POPULATION", "总体至少需要包含 1 条记录")
  }

  let (totals_json, total_minor, primary_cur) = aggregate_totals_by_currency(
    combined,
  )
  let digest = compute_population_digest(combined)
  let now = @plugin_kit.now_iso()

  let ver_stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(version_no), 0) FROM populations WHERE project_id = ?",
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
  let pop_name = if name.trim().to_owned() == "" {
    "总体快照 v\{ver_no}（\{combined.length()}笔）"
  } else {
    name.trim().to_owned()
  }

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ps = prepare_stmt(
      self.conn,
      "INSERT INTO populations (id, workspace_id, domain_id, project_id, version_no, name, row_count, totals_by_currency_json, total_minor, currency, digest, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(ps, 1, pop_id)
    bind_str(ps, 2, DEFAULT_WORKSPACE_ID)
    bind_str(ps, 3, p.domain_id)
    bind_str(ps, 4, project_id)
    bind_int(ps, 5, ver_no)
    bind_str(ps, 6, pop_name)
    bind_int(ps, 7, combined.length())
    bind_str(ps, 8, totals_json)
    bind_i64(ps, 9, total_minor)
    bind_str(ps, 10, primary_cur)
    bind_str(ps, 11, digest)
    bind_int(ps, 12, actor.userid)
    bind_str(ps, 13, now)
    step_and_finalize(ps)

    for r in combined {
      let rs = prepare_stmt(
        self.conn,
        "INSERT INTO population_rows (id, population_id, source_key, amount_minor, currency, stratum, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      bind_str(rs, 1, r.id)
      bind_str(rs, 2, pop_id)
      bind_str(rs, 3, r.source_key)
      bind_i64(rs, 4, r.amount_minor)
      bind_str(rs, 5, r.currency)
      bind_str(rs, 6, r.stratum)
      bind_str(rs, 7, r.payload_json)
      step_and_finalize(rs)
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
    "population",
    pop_id,
    actor.userid,
    actor.nickname,
    "population.import",
    after_json="{\"versionNo\":\{ver_no},\"rowCount\":\{combined.length()},\"digest\":\"\{digest}\"}",
  )
  self.get_population(pop_id).unwrap()
}

///|
pub fn Store::preview_sample(
  self : Store,
  population_id : String,
  method : String,
  seed : Int64,
  sample_size : Int32,
  manual_keys : Array[String],
  justification : String,
  actor : AuthUser,
) -> (PopulationRecord, Array[SamplePreviewItem]) raise @plugin_kit.ApiFail {
  let pop = match self.get_population(population_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("未找到对应的总体版本")
  }
  let _ = self.get_project_for_user(pop.project_id, actor)
  let rows = self.list_population_rows(population_id)
  let picked = compute_audit_sample(
    rows,
    method,
    seed,
    sample_size,
    manual_keys=manual_keys,
    justification=justification,
  )
  (pop, picked)
}

///|
pub fn Store::freeze_sample_set(
  self : Store,
  population_id : String,
  method : String,
  seed : Int64,
  sample_size : Int32,
  manual_keys : Array[String],
  justification : String,
  actor : AuthUser,
) -> (SampleSetRecord, Array[SampleItemRecord]) raise @plugin_kit.ApiFail {
  let pop = match self.get_population(population_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("未找到对应的总体版本")
  }
  let p = self.get_project_for_user(pop.project_id, actor)
  if !actor.can_perform_workpaper() {
    raise @plugin_kit.Forbidden("无权冻结审计样本集")
  }
  let rows = self.list_population_rows(population_id)
  let picked = compute_audit_sample(
    rows,
    method,
    seed,
    sample_size,
    manual_keys=manual_keys,
    justification=justification,
  )
  let set_id = self.next_id("ss")
  let now = @plugin_kit.now_iso()
  let items_out : Array[SampleItemRecord] = []

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ss = prepare_stmt(
      self.conn,
      "INSERT INTO sample_sets (id, workspace_id, domain_id, project_id, population_id, method, seed, algorithm_version, selected_count, strata_json, justification, frozen_by, frozen_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, ?, ?, ?)",
    )
    bind_str(ss, 1, set_id)
    bind_str(ss, 2, DEFAULT_WORKSPACE_ID)
    bind_str(ss, 3, p.domain_id)
    bind_str(ss, 4, p.id)
    bind_str(ss, 5, pop.id)
    bind_str(ss, 6, method)
    bind_i64(ss, 7, seed)
    bind_str(ss, 8, SAMPLING_ALGORITHM_VERSION)
    bind_int(ss, 9, picked.length())
    bind_str(ss, 10, justification)
    bind_int(ss, 11, actor.userid)
    bind_str(ss, 12, now)
    bind_str(ss, 13, now)
    step_and_finalize(ss)

    for it in picked {
      let item_id = self.next_id("si")
      let si = prepare_stmt(
        self.conn,
        "INSERT INTO sample_items (id, set_id, row_id, source_key, amount_minor, currency, stratum, selection_reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      bind_str(si, 1, item_id)
      bind_str(si, 2, set_id)
      bind_str(si, 3, it.row.id)
      bind_str(si, 4, it.row.source_key)
      bind_i64(si, 5, it.row.amount_minor)
      bind_str(si, 6, it.row.currency)
      bind_str(si, 7, it.row.stratum)
      bind_str(si, 8, it.selection_reason)
      step_and_finalize(si)
      items_out.push({
        id: item_id,
        set_id,
        row_id: it.row.id,
        source_key: it.row.source_key,
        amount_minor: it.row.amount_minor,
        currency: it.row.currency,
        stratum: it.row.stratum,
        selection_reason: it.selection_reason,
        payload_json: it.row.payload_json,
      })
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
    "sample_set",
    set_id,
    actor.userid,
    actor.nickname,
    "sample.freeze",
    after_json="{\"populationId\":\"\{pop.id}\",\"populationVersion\":\{pop.version_no},\"method\":\"\{method}\",\"seed\":\{seed},\"count\":\{picked.length()}}",
  )
  let rec : SampleSetRecord = {
    id: set_id,
    project_id: p.id,
    population_id: pop.id,
    population_version_no: pop.version_no,
    method,
    seed,
    algorithm_version: SAMPLING_ALGORITHM_VERSION,
    selected_count: picked.length(),
    strata_json: "{}",
    justification,
    frozen_by: actor.userid,
    frozen_at: now,
  }
  (rec, items_out)
}

///|
pub fn Store::list_sample_sets(
  self : Store,
  project_id : String,
) -> Array[(SampleSetRecord, Array[SampleItemRecord])] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT s.id, s.project_id, s.population_id, p.version_no, s.method, s.seed, s.algorithm_version, s.selected_count, s.strata_json, s.justification, s.frozen_by, s.frozen_at FROM sample_sets s JOIN populations p ON p.id = s.population_id WHERE s.project_id = ? ORDER BY s.frozen_at DESC",
  ) catch {
    _ => return []
  }
  bind_str(stmt, 1, project_id)
  let sets : Array[SampleSetRecord] = []
  try {
    while stmt.step() {
      sets.push({
        id: col_str(stmt, 0),
        project_id: col_str(stmt, 1),
        population_id: col_str(stmt, 2),
        population_version_no: col_int(stmt, 3),
        method: col_str(stmt, 4),
        seed: col_i64(stmt, 5),
        algorithm_version: col_str(stmt, 6),
        selected_count: col_int(stmt, 7),
        strata_json: col_str(stmt, 8),
        justification: col_str(stmt, 9),
        frozen_by: col_int(stmt, 10),
        frozen_at: col_str(stmt, 11),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  let out : Array[(SampleSetRecord, Array[SampleItemRecord])] = []
  for s in sets {
    out.push((s, self.list_sample_items(s.id)))
  }
  out
}

///|
pub fn Store::list_sample_items(
  self : Store,
  set_id : String,
) -> Array[SampleItemRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT si.id, si.set_id, si.row_id, si.source_key, si.amount_minor, si.currency, si.stratum, si.selection_reason, COALESCE(pr.payload_json, '{}') FROM sample_items si LEFT JOIN population_rows pr ON pr.id = si.row_id WHERE si.set_id = ? ORDER BY si.source_key ASC",
  ) catch {
    _ => return []
  }
  bind_str(stmt, 1, set_id)
  let out : Array[SampleItemRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        set_id: col_str(stmt, 1),
        row_id: col_str(stmt, 2),
        source_key: col_str(stmt, 3),
        amount_minor: col_i64(stmt, 4),
        currency: col_str(stmt, 5),
        stratum: col_str(stmt, 6),
        selection_reason: col_str(stmt, 7),
        payload_json: col_str(stmt, 8),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_evidence_items(
  self : Store,
  request_id : String,
) -> Array[EvidenceItemRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, request_id, revision_no, file_id, filename, size_bytes, sha256, classification, note, submitted_by, submitted_by_name, created_at FROM evidence_items WHERE request_id = ? ORDER BY revision_no ASC",
  ) catch {
    _ => return []
  }
  bind_str(stmt, 1, request_id)
  let out : Array[EvidenceItemRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        request_id: col_str(stmt, 1),
        revision_no: col_int(stmt, 2),
        file_id: col_str(stmt, 3),
        filename: col_str(stmt, 4),
        size_bytes: col_i64(stmt, 5),
        sha256: col_str(stmt, 6),
        classification: col_str(stmt, 7),
        note: col_str(stmt, 8),
        submitted_by: col_int(stmt, 9),
        submitted_by_name: col_str(stmt, 10),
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
pub fn Store::list_evidence_requests(
  self : Store,
  user : AuthUser,
  project_id~ : String = "",
) -> Array[(EvidenceRequestRecord, Array[EvidenceItemRecord])] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT r.id, r.project_id, p.code, p.name, r.sample_id, COALESCE(si.source_key,''), r.title, r.description, r.assignee_id, r.assignee_name, r.due_date, r.status, r.return_reason, r.row_version, r.created_at, r.updated_at, p.domain_id FROM evidence_requests r JOIN audit_projects p ON p.id = r.project_id LEFT JOIN sample_items si ON si.id = r.sample_id ORDER BY r.due_date ASC, r.created_at DESC",
  ) catch {
    _ => return []
  }
  let out : Array[(EvidenceRequestRecord, Array[EvidenceItemRecord])] = []
  try {
    while stmt.step() {
      let pid = col_str(stmt, 1)
      let assignee_id = col_int(stmt, 8)
      let dom = col_str(stmt, 16)
      if project_id != "" && pid != project_id {
        continue
      }
      // Strict scope isolation (AU-02): auditee only sees own assigned requests
      if user.can_access_audit_workspace() {
        if user.domain_id != "*" && user.domain_id != "internal_audit" &&
          user.domain_id != "" && user.domain_id != dom {
          continue
        }
      } else if assignee_id != user.userid {
        continue
      }
      let rec : EvidenceRequestRecord = {
        id: col_str(stmt, 0),
        project_id: pid,
        project_code: col_str(stmt, 2),
        project_name: col_str(stmt, 3),
        sample_id: col_str(stmt, 4),
        sample_source_key: col_str(stmt, 5),
        title: col_str(stmt, 6),
        description: col_str(stmt, 7),
        assignee_id,
        assignee_name: col_str(stmt, 9),
        due_date: col_str(stmt, 10),
        status: col_str(stmt, 11),
        return_reason: col_str(stmt, 12),
        row_version: col_int(stmt, 13),
        created_at: col_str(stmt, 14),
        updated_at: col_str(stmt, 15),
      }
      out.push((rec, self.list_evidence_items(rec.id)))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_evidence_request(
  self : Store,
  project_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> EvidenceRequestRecord raise @plugin_kit.ApiFail {
  let p = self.get_project_for_user(project_id, actor)
  if !actor.can_perform_workpaper() {
    raise @plugin_kit.Forbidden("无权发起资料请求")
  }
  let title = json_str(body, "title", "").trim().to_owned()
  let assignee_id = json_int(body, "assigneeId", 0)
  let assignee_name = json_str(body, "assigneeName", "").trim().to_owned()
  let due_date = json_str(body, "dueDate", "").trim().to_owned()
  if title == "" || assignee_id <= 0 || due_date == "" {
    raise @plugin_kit.BadRequest(
      "FIELDS_REQUIRED",
      "资料请求标题、被审责任人与截止日期不能为空",
    )
  }
  let sample_id = json_str(body, "sampleId", "")
  let description = json_str(body, "description", "")
  let id = self.next_id("er")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO evidence_requests (id, workspace_id, domain_id, project_id, sample_id, title, description, assignee_id, assignee_name, due_date, status, return_reason, created_by, row_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', '', ?, 1, ?, ?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, p.domain_id)
  bind_str(stmt, 4, project_id)
  bind_str(stmt, 5, sample_id)
  bind_str(stmt, 6, title)
  bind_str(stmt, 7, description)
  bind_int(stmt, 8, assignee_id)
  bind_str(
    stmt,
    9,
    if assignee_name == "" { "成员#\{assignee_id}" } else { assignee_name },
  )
  bind_str(stmt, 10, due_date)
  bind_int(stmt, 11, actor.userid)
  bind_str(stmt, 12, now)
  bind_str(stmt, 13, now)
  step_and_finalize(stmt)

  self.enqueue_outbox(
    p.domain_id,
    assignee_id,
    "新内审资料请求：\{title}",
    "项目 \{p.code} 请于 \{due_date} 前提交审计资料（详见系统待我提供列表）。",
    link_query="auditee",
  )
  self.record_audit_event(
    p.domain_id,
    "evidence_request",
    id,
    actor.userid,
    actor.nickname,
    "evidence_request.create",
    after_json="{\"assigneeId\":\{assignee_id},\"dueDate\":\"\{due_date}\"}",
  )
  {
    id,
    project_id,
    project_code: p.code,
    project_name: p.name,
    sample_id,
    sample_source_key: "",
    title,
    description,
    assignee_id,
    assignee_name: if assignee_name == "" {
      "成员#\{assignee_id}"
    } else {
      assignee_name
    },
    due_date,
    status: "open",
    return_reason: "",
    row_version: 1,
    created_at: now,
    updated_at: now,
  }
}

///|
/// Submit evidence response (assignee-only; appends immutable revision_no, never overwrites old revisions).
pub fn Store::submit_evidence_response(
  self : Store,
  request_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> EvidenceItemRecord raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT project_id, domain_id, assignee_id, status FROM evidence_requests WHERE id = ?",
  )
  bind_str(stmt, 1, request_id)
  let mut found : (String, String, Int32, String)? = None
  try {
    if stmt.step() {
      found = Some(
        (col_str(stmt, 0), col_str(stmt, 1), col_int(stmt, 2), col_str(stmt, 3)),
      )
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  let (_, domain_id, assignee_id, _) = match found {
    Some(x) => x
    None => raise @plugin_kit.NotFound("未找到对应的资料请求")
  }
  if actor.userid != assignee_id {
    raise @plugin_kit.Forbidden("仅被分派的资料责任人可提交答复文件")
  }
  let file_id = json_str(body, "fileId", "")
  let mut filename = json_str(body, "filename", "").trim().to_owned()
  let mut size_bytes = json_i64(body, "sizeBytes", 0L)
  let mut sha256 = json_str(body, "sha256", "").trim().to_owned()
  let classification = {
    let c = json_str(body, "classification", "restricted")
    if c == "public" || c == "internal" || c == "restricted" {
      c
    } else {
      "restricted"
    }
  }
  let note = json_str(body, "note", "")

  if file_id != "" {
    let fs = prepare_stmt(
      self.conn,
      "SELECT filename, size_bytes, sha256 FROM files WHERE id = ?",
    )
    bind_str(fs, 1, file_id)
    try {
      if fs.step() {
        filename = col_str(fs, 0)
        size_bytes = col_i64(fs, 1)
        sha256 = col_str(fs, 2)
      }
    } catch {
      _ => ()
    }
    finish_stmt(fs)
  }
  if filename == "" {
    raise @plugin_kit.BadRequest("FILENAME_REQUIRED", "请上传证据文件或填写文件名")
  }
  if sha256 == "" {
    sha256 = @plugin_kit.sha256_hex(
      @utf8.encode("\{request_id}|\{filename}|\{note}|\{@plugin_kit.now_ms()}"),
    )
  }

  let rev_stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(revision_no), 0) FROM evidence_items WHERE request_id = ?",
  )
  bind_str(rev_stmt, 1, request_id)
  let mut rev_no : Int32 = 0
  try {
    if rev_stmt.step() {
      rev_no = col_int(rev_stmt, 0) + 1
    }
  } catch {
    _ => ()
  }
  finish_stmt(rev_stmt)

  let item_id = self.next_id("ev")
  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO evidence_items (id, request_id, revision_no, file_id, filename, size_bytes, sha256, classification, note, submitted_by, submitted_by_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(ins, 1, item_id)
    bind_str(ins, 2, request_id)
    bind_int(ins, 3, rev_no)
    bind_str(ins, 4, file_id)
    bind_str(ins, 5, filename)
    bind_i64(ins, 6, size_bytes)
    bind_str(ins, 7, sha256)
    bind_str(ins, 8, classification)
    bind_str(ins, 9, note)
    bind_int(ins, 10, actor.userid)
    bind_str(ins, 11, actor.nickname)
    bind_str(ins, 12, now)
    step_and_finalize(ins)

    let up = prepare_stmt(
      self.conn,
      "UPDATE evidence_requests SET status = 'submitted', return_reason = '', row_version = row_version + 1, updated_at = ? WHERE id = ?",
    )
    bind_str(up, 1, now)
    bind_str(up, 2, request_id)
    step_and_finalize(up)
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.record_audit_event(
    domain_id,
    "evidence_request",
    request_id,
    actor.userid,
    actor.nickname,
    "evidence.submit",
    after_json="{\"evidenceId\":\"\{item_id}\",\"revisionNo\":\{rev_no},\"sha256\":\"\{sha256}\"}",
  )
  {
    id: item_id,
    request_id,
    revision_no: rev_no,
    file_id,
    filename,
    size_bytes,
    sha256,
    classification,
    note,
    submitted_by: actor.userid,
    submitted_by_name: actor.nickname,
    created_at: now,
  }
}

///|
pub fn Store::return_or_accept_evidence_request(
  self : Store,
  request_id : String,
  decision : String,
  reason : String,
  actor : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  if !actor.can_perform_workpaper() {
    raise @plugin_kit.Forbidden("无权受理或退回资料请求")
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT project_id, domain_id FROM evidence_requests WHERE id = ?",
  )
  bind_str(stmt, 1, request_id)
  let mut found : (String, String)? = None
  try {
    if stmt.step() {
      found = Some((col_str(stmt, 0), col_str(stmt, 1)))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  let (pid, dom) = match found {
    Some(x) => x
    None => raise @plugin_kit.NotFound("未找到资料请求")
  }
  let _ = self.get_project_for_user(pid, actor)
  if decision == "return" && reason.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest("REASON_REQUIRED", "缺件退回必须填写原因说明")
  }
  let next_status = if decision == "accept" { "accepted" } else { "returned" }
  let up = prepare_stmt(
    self.conn,
    "UPDATE evidence_requests SET status = ?, return_reason = ?, row_version = row_version + 1, updated_at = ? WHERE id = ?",
  )
  bind_str(up, 1, next_status)
  bind_str(up, 2, if decision == "return" { reason.trim().to_owned() } else { "" })
  bind_str(up, 3, @plugin_kit.now_iso())
  bind_str(up, 4, request_id)
  step_and_finalize(up)
  self.record_audit_event(
    dom,
    "evidence_request",
    request_id,
    actor.userid,
    actor.nickname,
    "evidence_request.\{decision}",
    reason=reason,
  )
}

///|
fn scan_workpaper(stmt : @sqlite3.Statement) -> WorkpaperRecord {
  {
    id: col_str(stmt, 0),
    project_id: col_str(stmt, 1),
    program_version_id: col_str(stmt, 2),
    sample_id: col_str(stmt, 3),
    sample_source_key: col_str(stmt, 4),
    ref_code: col_str(stmt, 5),
    title: col_str(stmt, 6),
    procedure_text: col_str(stmt, 7),
    expected_result: col_str(stmt, 8),
    execution_notes: col_str(stmt, 9),
    conclusion: col_str(stmt, 10),
    status: col_str(stmt, 11),
    revision_no: col_int(stmt, 12),
    performer_id: col_int(stmt, 13),
    performer_name: col_str(stmt, 14),
    reviewer_id: col_int(stmt, 15),
    reviewer_name: col_str(stmt, 16),
    review_note: col_str(stmt, 17),
    locked_evidence_json: col_str(stmt, 18),
    row_version: col_int(stmt, 19),
    created_at: col_str(stmt, 20),
    updated_at: col_str(stmt, 21),
  }
}

///|
pub fn Store::workpaper_allowed_actions(
  self : Store,
  wp : WorkpaperRecord,
  user : AuthUser,
) -> Array[String] {
  let _ = self
  let out : Array[String] = []
  if !user.can_access_audit_workspace() {
    return out
  }
  if wp.status == "draft" && (user.userid == wp.performer_id || user.can_lead_project()) {
    out.push("submit")
    out.push("delete_draft")
  }
  if wp.status == "submitted" && user.can_review() && user.userid != wp.performer_id {
    out.push("accept")
    out.push("return")
  }
  out
}

///|
pub fn Store::list_workpapers(
  self : Store,
  project_id : String,
  user : AuthUser,
) -> Array[WorkpaperRecord] raise @plugin_kit.ApiFail {
  let _ = self.get_project_for_user(project_id, user)
  let stmt = prepare_stmt(
    self.conn,
    "SELECT w.id, w.project_id, w.program_version_id, w.sample_id, COALESCE(si.source_key,''), w.ref_code, w.title, w.procedure_text, w.expected_result, w.execution_notes, w.conclusion, w.status, w.revision_no, w.performer_id, w.performer_name, w.reviewer_id, w.reviewer_name, w.review_note, w.locked_evidence_json, w.row_version, w.created_at, w.updated_at FROM workpapers w LEFT JOIN sample_items si ON si.id = w.sample_id WHERE w.project_id = ? ORDER BY w.ref_code ASC",
  )
  bind_str(stmt, 1, project_id)
  let out : Array[WorkpaperRecord] = []
  try {
    while stmt.step() {
      out.push(scan_workpaper(stmt))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::get_workpaper_raw(
  self : Store,
  workpaper_id : String,
) -> WorkpaperRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT w.id, w.project_id, w.program_version_id, w.sample_id, COALESCE(si.source_key,''), w.ref_code, w.title, w.procedure_text, w.expected_result, w.execution_notes, w.conclusion, w.status, w.revision_no, w.performer_id, w.performer_name, w.reviewer_id, w.reviewer_name, w.review_note, w.locked_evidence_json, w.row_version, w.created_at, w.updated_at FROM workpapers w LEFT JOIN sample_items si ON si.id = w.sample_id WHERE w.id = ?",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, workpaper_id)
  let mut res : WorkpaperRecord? = None
  try {
    if stmt.step() {
      res = Some(scan_workpaper(stmt))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  res
}

///|
pub fn Store::create_workpaper_draft(
  self : Store,
  project_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> WorkpaperRecord raise @plugin_kit.ApiFail {
  let p = self.get_project_for_user(project_id, actor)
  if !actor.can_perform_workpaper() {
    raise @plugin_kit.Forbidden("无权编制审计底稿")
  }
  let title = json_str(body, "title", "").trim().to_owned()
  if title == "" {
    raise @plugin_kit.BadRequest("TITLE_REQUIRED", "底稿标题不能为空")
  }
  let existing_cnt = scalar_i64(
    self.conn,
    "SELECT COUNT(*) FROM workpapers WHERE project_id = '\{project_id}'",
  )
  let ref_code = {
    let rc = json_str(body, "refCode", "").trim().to_owned()
    if rc == "" { "WP-0\{existing_cnt + 1L}" } else { rc }
  }
  let program_version_id = json_str(body, "programVersionId", "")
  let sample_id = json_str(body, "sampleId", "")
  let procedure_text = json_str(body, "procedureText", "")
  let expected_result = json_str(body, "expectedResult", "")
  let execution_notes = json_str(body, "executionNotes", "")
  let conclusion = json_str(body, "conclusion", "pending")
  let evidence_ids = json_str_array(body, "evidenceIds")
  let page_ref = json_str(body, "pageRef", "P1")
  let id = self.next_id("wp")
  let now = @plugin_kit.now_iso()

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let stmt = prepare_stmt(
      self.conn,
      "INSERT INTO workpapers (id, workspace_id, domain_id, project_id, program_version_id, sample_id, ref_code, title, procedure_text, expected_result, execution_notes, conclusion, status, revision_no, performer_id, performer_name, reviewer_id, reviewer_name, review_note, locked_evidence_json, row_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', 1, ?, ?, ?, ?, '', '[]', 1, ?, ?)",
    )
    bind_str(stmt, 1, id)
    bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
    bind_str(stmt, 3, p.domain_id)
    bind_str(stmt, 4, project_id)
    bind_str(stmt, 5, program_version_id)
    bind_str(stmt, 6, sample_id)
    bind_str(stmt, 7, ref_code)
    bind_str(stmt, 8, title)
    bind_str(stmt, 9, procedure_text)
    bind_str(stmt, 10, expected_result)
    bind_str(stmt, 11, execution_notes)
    bind_str(stmt, 12, conclusion)
    bind_int(stmt, 13, actor.userid)
    bind_str(stmt, 14, actor.nickname)
    bind_int(stmt, 15, p.reviewer_id)
    bind_str(stmt, 16, p.reviewer_name)
    bind_str(stmt, 17, now)
    bind_str(stmt, 18, now)
    step_and_finalize(stmt)

    for ev_id in evidence_ids {
      let evq = prepare_stmt(
        self.conn,
        "SELECT revision_no, sha256 FROM evidence_items WHERE id = ?",
      )
      bind_str(evq, 1, ev_id)
      let mut found_ev : (Int32, String)? = None
      try {
        if evq.step() {
          found_ev = Some((col_int(evq, 0), col_str(evq, 1)))
        }
      } catch {
        _ => ()
      }
      finish_stmt(evq)
      if found_ev is Some((rev, sha)) {
        let we = prepare_stmt(
          self.conn,
          "INSERT INTO workpaper_evidence (id, workpaper_id, evidence_id, revision_no, file_sha256, page_ref, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        bind_str(we, 1, self.next_id("wpe"))
        bind_str(we, 2, id)
        bind_str(we, 3, ev_id)
        bind_int(we, 4, rev)
        bind_str(we, 5, sha)
        bind_str(we, 6, page_ref)
        bind_str(we, 7, now)
        step_and_finalize(we)
      }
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
    "workpaper",
    id,
    actor.userid,
    actor.nickname,
    "workpaper.create_draft",
    after_json="{\"refCode\":\"\{ref_code}\",\"status\":\"draft\"}",
  )
  self.get_workpaper_raw(id).unwrap()
}

///|
/// Submit workpaper: locks referenced evidence revisions and auto-moves project to `review`
/// when all workpapers in the project have been submitted.
pub fn Store::submit_workpaper(
  self : Store,
  workpaper_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> WorkpaperRecord raise @plugin_kit.ApiFail {
  let wp = match self.get_workpaper_raw(workpaper_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("未找到对应的审计底稿")
  }
  let p = self.get_project_for_user(wp.project_id, actor)
  if actor.userid != wp.performer_id && !actor.can_lead_project() {
    raise @plugin_kit.Forbidden("仅底稿执行人或项目主审可提交底稿")
  }
  if wp.status != "draft" {
    raise @plugin_kit.Conflict("WORKPAPER_NOT_DRAFT", "仅草稿状态底稿可提交复核")
  }
  let execution_notes = match body.get("executionNotes") {
    Some(String(s)) if s.trim().to_owned() != "" => s
    _ => wp.execution_notes
  }
  let conclusion = match body.get("conclusion") {
    Some(String(s)) if s.trim().to_owned() != "" => s
    _ => wp.conclusion
  }
  if conclusion == "" || conclusion == "pending" {
    raise @plugin_kit.BadRequest("CONCLUSION_REQUIRED", "提交底稿前必须填写审计结论（effective/exception/na）")
  }

  // Snapshot locked evidence digests so newer revisions on evidence_requests never overwrite locked proof
  let ev_stmt = prepare_stmt(
    self.conn,
    "SELECT evidence_id, revision_no, file_sha256, page_ref FROM workpaper_evidence WHERE workpaper_id = ?",
  )
  bind_str(ev_stmt, 1, workpaper_id)
  let locked : Array[Json] = []
  try {
    while ev_stmt.step() {
      let em : Map[String, Json] = Map([])
      em["evidenceId"] = Json::string(col_str(ev_stmt, 0))
      em["revisionNo"] = Json::number(col_int(ev_stmt, 1).to_double())
      em["sha256"] = Json::string(col_str(ev_stmt, 2))
      em["pageRef"] = Json::string(col_str(ev_stmt, 3))
      locked.push(Json::object(em))
    }
  } catch {
    _ => ()
  }
  finish_stmt(ev_stmt)
  let locked_json = Json::array(locked).stringify()
  let now = @plugin_kit.now_iso()

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let up = prepare_stmt(
      self.conn,
      "UPDATE workpapers SET execution_notes = ?, conclusion = ?, status = 'submitted', locked_evidence_json = ?, row_version = row_version + 1, updated_at = ? WHERE id = ?",
    )
    bind_str(up, 1, execution_notes)
    bind_str(up, 2, conclusion)
    bind_str(up, 3, locked_json)
    bind_str(up, 4, now)
    bind_str(up, 5, workpaper_id)
    step_and_finalize(up)

    // Auto-transition project fieldwork -> review if all workpapers are submitted/accepted
    if p.status == "fieldwork" {
      let draft_cnt = scalar_i64(
        self.conn,
        "SELECT COUNT(*) FROM workpapers WHERE project_id = '\{p.id}' AND status = 'draft'",
      )
      if draft_cnt == 0L {
        let pup = prepare_stmt(
          self.conn,
          "UPDATE audit_projects SET status = 'review', row_version = row_version + 1, updated_at = ? WHERE id = ?",
        )
        bind_str(pup, 1, now)
        bind_str(pup, 2, p.id)
        step_and_finalize(pup)
      }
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
    "workpaper",
    workpaper_id,
    actor.userid,
    actor.nickname,
    "workpaper.submit",
    before_json="{\"status\":\"draft\"}",
    after_json="{\"status\":\"submitted\",\"conclusion\":\"\{conclusion}\"}",
  )
  self.get_workpaper_raw(workpaper_id).unwrap()
}

///|
/// Independent workpaper review (AU-03):
/// - Strictly rejects performer reviewing own workpaper (SELF_REVIEW_FORBIDDEN)
/// - Return requires explicit reason, resets to draft and increments revision_no
pub fn Store::review_workpaper(
  self : Store,
  workpaper_id : String,
  decision : String,
  note : String,
  actor : AuthUser,
) -> WorkpaperRecord raise @plugin_kit.ApiFail {
  let wp = match self.get_workpaper_raw(workpaper_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("未找到对应的审计底稿")
  }
  let p = self.get_project_for_user(wp.project_id, actor)
  if !actor.can_review() {
    raise @plugin_kit.Forbidden("无权执行独立复核")
  }
  if actor.userid == wp.performer_id {
    raise @plugin_kit.Forbidden("SELF_REVIEW_FORBIDDEN: 执行人与复核人不能相同，严禁自审本人底稿")
  }
  let conflicts = parse_int_array_json(p.conflict_user_ids_json)
  if conflicts.contains(actor.userid) {
    raise @plugin_kit.Forbidden("CONFLICT_OF_INTEREST: 利益冲突回避人员不得复核该项目底稿")
  }
  if wp.status != "submitted" {
    raise @plugin_kit.Conflict("WORKPAPER_NOT_SUBMITTED", "仅已提交复核的底稿可执行复核")
  }
  if decision != "accept" && decision != "return" {
    raise @plugin_kit.BadRequest("INVALID_DECISION", "复核决定仅支持 accept 或 return")
  }
  if decision == "return" && note.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest("REASON_REQUIRED", "退回底稿必须填写复核退回理由")
  }
  let now = @plugin_kit.now_iso()
  if decision == "accept" {
    let up = prepare_stmt(
      self.conn,
      "UPDATE workpapers SET status = 'accepted', reviewer_id = ?, reviewer_name = ?, review_note = ?, row_version = row_version + 1, updated_at = ? WHERE id = ?",
    )
    bind_int(up, 1, actor.userid)
    bind_str(up, 2, actor.nickname)
    bind_str(up, 3, note.trim().to_owned())
    bind_str(up, 4, now)
    bind_str(up, 5, workpaper_id)
    step_and_finalize(up)
  } else {
    let up = prepare_stmt(
      self.conn,
      "UPDATE workpapers SET status = 'draft', revision_no = revision_no + 1, reviewer_id = ?, reviewer_name = ?, review_note = ?, row_version = row_version + 1, updated_at = ? WHERE id = ?",
    )
    bind_int(up, 1, actor.userid)
    bind_str(up, 2, actor.nickname)
    bind_str(up, 3, note.trim().to_owned())
    bind_str(up, 4, now)
    bind_str(up, 5, workpaper_id)
    step_and_finalize(up)
  }
  self.record_audit_event(
    p.domain_id,
    "workpaper",
    workpaper_id,
    actor.userid,
    actor.nickname,
    "workpaper.\{decision}",
    before_json="{\"status\":\"submitted\",\"revisionNo\":\{wp.revision_no}}",
    after_json="{\"status\":\"\{if decision == "accept" { "accepted" } else { "draft" }}\"}",
    reason=note.trim().to_owned(),
  )
  self.get_workpaper_raw(workpaper_id).unwrap()
}
