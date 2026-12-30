///|
/// Risk Control core domain operations:
/// - Versioned 5x5 Matrices & Appetite Rules (RI-05: immutable history, non-overlapping publish)
/// - Risks Registry, Activation, Cycle-Safe Alias-Preserving Merge, Close & Reopen (RI-06)
/// - Inherent & Residual Assessments: preview, draft, control-evidence gate on submit,
///   independent review with strict self-review prohibition (RI-01)

///|
fn Store::load_appetite_rules(
  self : Store,
  matrix_version_id : String,
) -> Array[AppetiteRuleRecord] {
  let out : Array[AppetiteRuleRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, matrix_version_id, category, maximum_band FROM appetite_rules WHERE matrix_version_id = ?1 ORDER BY category",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, matrix_version_id)
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        matrix_version_id: col_str(stmt, 1),
        category: col_str(stmt, 2),
        maximum_band: col_str(stmt, 3),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_matrices(
  self : Store,
  user : AuthUser,
) -> Array[MatrixVersionRecord] {
  let out : Array[MatrixVersionRecord] = []
  let stmt = if user.domain_id == "*" {
    prepare_stmt(
      self.conn,
      "SELECT id, workspace_id, domain_id, code, name, version_no, axes_json, bands_json, aggregation, effective_date, status, row_version, created_at, updated_at FROM matrix_versions WHERE workspace_id = ?1 ORDER BY domain_id, effective_date DESC, version_no DESC",
    ) catch {
      _ => return out
    }
  } else {
    prepare_stmt(
      self.conn,
      "SELECT id, workspace_id, domain_id, code, name, version_no, axes_json, bands_json, aggregation, effective_date, status, row_version, created_at, updated_at FROM matrix_versions WHERE workspace_id = ?1 AND domain_id = ?2 ORDER BY effective_date DESC, version_no DESC",
    ) catch {
      _ => return out
    }
  }
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  if user.domain_id != "*" {
    bind_str(stmt, 2, user.domain_id)
  }
  try {
    while stmt.step() {
      let id = col_str(stmt, 0)
      out.push({
        id,
        workspace_id: col_str(stmt, 1),
        domain_id: col_str(stmt, 2),
        code: col_str(stmt, 3),
        name: col_str(stmt, 4),
        version_no: col_int(stmt, 5),
        axes_json: col_str(stmt, 6),
        bands_json: col_str(stmt, 7),
        aggregation: col_str(stmt, 8),
        effective_date: col_str(stmt, 9),
        status: col_str(stmt, 10),
        row_version: col_int(stmt, 11),
        created_at: col_str(stmt, 12),
        updated_at: col_str(stmt, 13),
        appetite_rules: self.load_appetite_rules(id),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::get_matrix_by_id(
  self : Store,
  id : String,
) -> MatrixVersionRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, workspace_id, domain_id, code, name, version_no, axes_json, bands_json, aggregation, effective_date, status, row_version, created_at, updated_at FROM matrix_versions WHERE id = ?1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let mut rec : MatrixVersionRecord? = None
  try {
    if stmt.step() {
      rec = Some({
        id: col_str(stmt, 0),
        workspace_id: col_str(stmt, 1),
        domain_id: col_str(stmt, 2),
        code: col_str(stmt, 3),
        name: col_str(stmt, 4),
        version_no: col_int(stmt, 5),
        axes_json: col_str(stmt, 6),
        bands_json: col_str(stmt, 7),
        aggregation: col_str(stmt, 8),
        effective_date: col_str(stmt, 9),
        status: col_str(stmt, 10),
        row_version: col_int(stmt, 11),
        created_at: col_str(stmt, 12),
        updated_at: col_str(stmt, 13),
        appetite_rules: self.load_appetite_rules(id),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  rec
}

///|
pub fn Store::get_active_matrix_for_domain(
  self : Store,
  domain_id : String,
) -> MatrixVersionRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id FROM matrix_versions WHERE workspace_id = ?1 AND domain_id = ?2 AND status = 'published' ORDER BY effective_date DESC, version_no DESC LIMIT 1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, domain_id)
  let mut mid = ""
  try {
    if stmt.step() {
      mid = col_str(stmt, 0)
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  if mid == "" {
    return None
  }
  self.get_matrix_by_id(mid)
}

///|
pub fn Store::create_matrix_draft(
  self : Store,
  user : AuthUser,
  body : Map[String, Json],
  req_id : String,
) -> MatrixVersionRecord raise @plugin_kit.ApiFail {
  let code = json_str(body, "code", "MTX-SC").trim().to_owned()
  let name = json_str(body, "name", "").trim().to_owned()
  let effective_date = json_str(body, "effectiveDate", today_ymd_utc())
    .trim()
    .to_owned()
  let req_domain = json_str(body, "domainId", "").trim().to_owned()
  let domain_id = if user.domain_id == "*" {
    if req_domain == "" { DEFAULT_DOMAIN_ID } else { req_domain }
  } else {
    if req_domain != "" && req_domain != user.domain_id {
      raise @plugin_kit.Forbidden("无权跨业务域创建风险矩阵")
    }
    user.domain_id
  }
  if code == "" || name == "" || effective_date == "" {
    raise @plugin_kit.BadRequest(
      "MATRIX_FIELDS_REQUIRED",
      "矩阵编码、名称与生效日期为必填项",
    )
  }
  let bands : MatrixBands = {
    low_max: json_int(body, "lowMax", 4),
    medium_max: json_int(body, "mediumMax", 9),
    high_max: json_int(body, "highMax", 16),
  }
  if !validate_matrix_bands(bands) {
    raise @plugin_kit.BadRequest(
      "INVALID_MATRIX_BANDS",
      "矩阵等级阈值必须满足 1 <= lowMax < mediumMax < highMax < 25",
    )
  }
  let aggregation = json_str(body, "aggregation", "max").trim().to_owned()
  if aggregation != "max" {
    raise @plugin_kit.BadRequest(
      "INVALID_AGGREGATION",
      "多维影响聚合规则仅支持 max（取最大值不冲淡高影响）",
    )
  }
  let axes_json = json_str(
    body,
    "axesJson",
    "{\"likelihood\":[\"罕见\",\"不太可能\",\"可能\",\"很可能\",\"几乎必然\"],\"impact\":[\"轻微\",\"较小\",\"中等\",\"重大\",\"灾难\"]}",
  )

  let stmt_v = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(version_no), 0) FROM matrix_versions WHERE workspace_id = ?1 AND domain_id = ?2 AND code = ?3",
  )
  bind_str(stmt_v, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt_v, 2, domain_id)
  bind_str(stmt_v, 3, code)
  let mut max_v : Int32 = 0
  try {
    if stmt_v.step() {
      max_v = col_int(stmt_v, 0)
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt_v)
  let next_v = max_v + 1
  let id = self.next_id("mtx")
  let now = now_iso_utc()
  let bands_json = serialize_matrix_bands(bands)

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO matrix_versions(id, workspace_id, domain_id, code, name, version_no, axes_json, bands_json, aggregation, effective_date, status, row_version, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,'max',?9,'draft',1,?10,?11)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, domain_id)
  bind_str(stmt, 4, code)
  bind_str(stmt, 5, name)
  bind_int(stmt, 6, next_v)
  bind_str(stmt, 7, axes_json)
  bind_str(stmt, 8, bands_json)
  bind_str(stmt, 9, effective_date)
  bind_str(stmt, 10, now)
  bind_str(stmt, 11, now)
  step_and_finalize(stmt)

  if body.get("appetiteRules") is Some(Array(rules)) {
    for item in rules {
      if item is Object(rm) {
        let cat = json_str(rm, "category", "").trim().to_owned()
        let max_b = json_str(rm, "maximumBand", "medium").trim().to_owned()
        if cat != "" &&
          (max_b == "low" || max_b == "medium" || max_b == "high" ||
          max_b == "critical") {
          let rid = self.next_id("apr")
          let rs = prepare_stmt(
            self.conn,
            "INSERT OR REPLACE INTO appetite_rules(id, matrix_version_id, category, maximum_band) VALUES (?1,?2,?3,?4)",
          )
          bind_str(rs, 1, rid)
          bind_str(rs, 2, id)
          bind_str(rs, 3, cat)
          bind_str(rs, 4, max_b)
          step_and_finalize(rs)
        }
      }
    }
  }

  let rec = match self.get_matrix_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Failed to reload matrix")
  }
  self.append_audit(
    domain_id,
    "matrix_version",
    id,
    user.userid,
    user.nickname,
    "create_draft",
    "{}",
    rec.to_json().stringify(),
    "新建矩阵草稿",
    "api",
    req_id,
  )
  rec
}

///|
/// Publish a draft matrix version: freezes effective_date, ensures no overlapping
/// effective_date in the same domain, supersedes prior published version WITHOUT
/// altering any historical approved assessments (RI-05).
pub fn Store::publish_matrix(
  self : Store,
  user : AuthUser,
  id : String,
  expected_version : Int32,
  req_id : String,
) -> MatrixVersionRecord raise @plugin_kit.ApiFail {
  if !user.can_manage_settings() {
    raise @plugin_kit.Forbidden("仅风险管理员可发布矩阵版本")
  }
  let cur = match self.get_matrix_by_id(id) {
    Some(m) if user.can_access_domain(m.domain_id) => m
    _ => raise @plugin_kit.NotFound("矩阵版本不存在")
  }
  if cur.status != "draft" {
    raise @plugin_kit.Conflict("MATRIX_NOT_DRAFT", "仅草稿状态矩阵允许发布")
  }
  if expected_version > 0 && cur.row_version != expected_version {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "矩阵版本已变更，请刷新后重试")
  }
  // Ensure effective_date does not collide with an already published/superseded matrix in same domain
  let chk = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM matrix_versions WHERE workspace_id = ?1 AND domain_id = ?2 AND id != ?3 AND status IN ('published','superseded') AND effective_date = ?4",
  )
  bind_str(chk, 1, DEFAULT_WORKSPACE_ID)
  bind_str(chk, 2, cur.domain_id)
  bind_str(chk, 3, cur.id)
  bind_str(chk, 4, cur.effective_date)
  let mut overlap = 0L
  try {
    if chk.step() {
      overlap = col_i64(chk, 0)
    }
  } catch {
    _ => ()
  }
  finish_stmt(chk)
  if overlap > 0L {
    raise @plugin_kit.Conflict(
      "EFFECTIVE_DATE_OVERLAP",
      "同业务域已存在相同生效日期的矩阵版本，请指定新的生效日期",
    )
  }

  let now = now_iso_utc()
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    // Supersede existing published matrices in the same domain; historical assessments remain untouched
    let s1 = prepare_stmt(
      self.conn,
      "UPDATE matrix_versions SET status = 'superseded', updated_at = ?1 WHERE workspace_id = ?2 AND domain_id = ?3 AND status = 'published'",
    )
    bind_str(s1, 1, now)
    bind_str(s1, 2, DEFAULT_WORKSPACE_ID)
    bind_str(s1, 3, cur.domain_id)
    step_and_finalize(s1)

    let s2 = prepare_stmt(
      self.conn,
      "UPDATE matrix_versions SET status = 'published', row_version = row_version + 1, updated_at = ?1 WHERE id = ?2 AND row_version = ?3",
    )
    bind_str(s2, 1, now)
    bind_str(s2, 2, cur.id)
    bind_int(s2, 3, cur.row_version)
    step_and_finalize(s2)

    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  let updated = match self.get_matrix_by_id(id) {
    Some(m) => m
    None => raise @plugin_kit.Internal("Failed to reload matrix")
  }
  self.append_audit(
    cur.domain_id,
    "matrix_version",
    id,
    user.userid,
    user.nickname,
    "publish",
    cur.to_json().stringify(),
    updated.to_json().stringify(),
    "发布新矩阵版本（历史已批评估保持原口径不重算）",
    "api",
    req_id,
  )
  updated
}

///|
fn Store::load_risk_aliases(self : Store, risk_id : String) -> Array[String] {
  let out : Array[String] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT alias_code FROM risk_aliases WHERE risk_id = ?1 ORDER BY alias_code",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, risk_id)
  try {
    while stmt.step() {
      out.push(col_str(stmt, 0))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::get_assessment_by_id(
  self : Store,
  id : String,
) -> AssessmentRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT a.id, a.workspace_id, a.domain_id, a.risk_id, a.period, a.revision_no, a.matrix_version_id, m.code, m.version_no, a.inherent_l, a.inherent_i, a.inherent_score, a.inherent_band, a.impact_finance, a.impact_compliance, a.impact_operations, a.residual_l, a.residual_i, a.residual_score, a.residual_band, a.residual_impact_finance, a.residual_impact_compliance, a.residual_impact_operations, a.control_ids_json, a.evidence_ids_json, a.rationale, a.assessor_id, a.assessor_name, a.reviewer_id, a.reviewer_name, a.review_comment, a.status, a.row_version, a.created_at, a.updated_at FROM assessments a LEFT JOIN matrix_versions m ON m.id = a.matrix_version_id WHERE a.id = ?1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let mut rec : AssessmentRecord? = None
  try {
    if stmt.step() {
      rec = Some({
        id: col_str(stmt, 0),
        workspace_id: col_str(stmt, 1),
        domain_id: col_str(stmt, 2),
        risk_id: col_str(stmt, 3),
        period: col_str(stmt, 4),
        revision_no: col_int(stmt, 5),
        matrix_version_id: col_str(stmt, 6),
        matrix_code: col_str(stmt, 7),
        matrix_version_no: col_int(stmt, 8),
        inherent_l: col_int(stmt, 9),
        inherent_i: col_int(stmt, 10),
        inherent_score: col_int(stmt, 11),
        inherent_band: col_str(stmt, 12),
        impact_finance: col_int(stmt, 13),
        impact_compliance: col_int(stmt, 14),
        impact_operations: col_int(stmt, 15),
        residual_l: col_int(stmt, 16),
        residual_i: col_int(stmt, 17),
        residual_score: col_int(stmt, 18),
        residual_band: col_str(stmt, 19),
        residual_impact_finance: col_int(stmt, 20),
        residual_impact_compliance: col_int(stmt, 21),
        residual_impact_operations: col_int(stmt, 22),
        control_ids_json: col_str(stmt, 23),
        evidence_ids_json: col_str(stmt, 24),
        rationale: col_str(stmt, 25),
        assessor_id: col_int(stmt, 26),
        assessor_name: col_str(stmt, 27),
        reviewer_id: col_int(stmt, 28),
        reviewer_name: col_str(stmt, 29),
        review_comment: col_str(stmt, 30),
        status: col_str(stmt, 31),
        row_version: col_int(stmt, 32),
        created_at: col_str(stmt, 33),
        updated_at: col_str(stmt, 34),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  rec
}

///|
pub fn Store::list_risk_assessments(
  self : Store,
  risk_id : String,
) -> Array[AssessmentRecord] {
  let out : Array[AssessmentRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id FROM assessments WHERE risk_id = ?1 ORDER BY period DESC, revision_no DESC, updated_at DESC",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, risk_id)
  let ids : Array[String] = []
  try {
    while stmt.step() {
      ids.push(col_str(stmt, 0))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  for aid in ids {
    if self.get_assessment_by_id(aid) is Some(a) {
      out.push(a)
    }
  }
  out
}

///|
fn Store::latest_approved_assessment(
  self : Store,
  risk_id : String,
) -> AssessmentRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id FROM assessments WHERE risk_id = ?1 AND status = 'approved' ORDER BY period DESC, revision_no DESC, updated_at DESC LIMIT 1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, risk_id)
  let mut aid = ""
  try {
    if stmt.step() {
      aid = col_str(stmt, 0)
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  if aid == "" {
    None
  } else {
    self.get_assessment_by_id(aid)
  }
}

///|
fn Store::active_acceptance_for_risk(
  self : Store,
  risk_id : String,
) -> AcceptanceRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id FROM risk_acceptances WHERE risk_id = ?1 AND status = 'approved' ORDER BY expires_on DESC LIMIT 1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, risk_id)
  let mut acc_id = ""
  try {
    if stmt.step() {
      acc_id = col_str(stmt, 0)
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  if acc_id == "" {
    None
  } else {
    self.get_acceptance_by_id(acc_id)
  }
}

///|
fn Store::count_active_alerts_for_risk(self : Store, risk_id : String) -> Int32 {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(DISTINCT a.id) FROM alerts a INNER JOIN risk_indicators ri ON ri.indicator_id = a.indicator_id WHERE ri.risk_id = ?1 AND a.state IN ('open','acknowledged')",
  ) catch {
    _ => return 0
  }
  bind_str(stmt, 1, risk_id)
  let mut cnt : Int32 = 0
  try {
    if stmt.step() {
      cnt = col_int(stmt, 0)
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  cnt
}

///|
fn Store::count_open_responses_for_risk(
  self : Store,
  risk_id : String,
) -> Int32 {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM responses WHERE risk_id = ?1 AND status != 'verified'",
  ) catch {
    _ => return 0
  }
  bind_str(stmt, 1, risk_id)
  let mut cnt : Int32 = 0
  try {
    if stmt.step() {
      cnt = col_int(stmt, 0)
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  cnt
}

///|
fn Store::count_linked_controls_for_risk(
  self : Store,
  risk_id : String,
) -> Int32 {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM risk_controls WHERE risk_id = ?1",
  ) catch {
    _ => return 0
  }
  bind_str(stmt, 1, risk_id)
  let mut cnt : Int32 = 0
  try {
    if stmt.step() {
      cnt = col_int(stmt, 0)
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  cnt
}

///|
pub fn Store::get_risk_by_id(self : Store, id : String) -> RiskRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, workspace_id, domain_id, code, title, objective, event_desc, cause, consequence, category, entity_name, source_ref, applicable_period, owner_id, owner_name, status, merged_into, row_version, created_at, updated_at FROM risks WHERE id = ?1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let mut rec : RiskRecord? = None
  try {
    if stmt.step() {
      let rid = col_str(stmt, 0)
      rec = Some({
        id: rid,
        workspace_id: col_str(stmt, 1),
        domain_id: col_str(stmt, 2),
        code: col_str(stmt, 3),
        title: col_str(stmt, 4),
        objective: col_str(stmt, 5),
        event_desc: col_str(stmt, 6),
        cause: col_str(stmt, 7),
        consequence: col_str(stmt, 8),
        category: col_str(stmt, 9),
        entity_name: col_str(stmt, 10),
        source_ref: col_str(stmt, 11),
        applicable_period: col_str(stmt, 12),
        owner_id: col_int(stmt, 13),
        owner_name: col_str(stmt, 14),
        status: col_str(stmt, 15),
        merged_into: col_str(stmt, 16),
        row_version: col_int(stmt, 17),
        created_at: col_str(stmt, 18),
        updated_at: col_str(stmt, 19),
        aliases: self.load_risk_aliases(rid),
        latest_assessment: self.latest_approved_assessment(rid),
        active_acceptance: self.active_acceptance_for_risk(rid),
        active_alert_count: self.count_active_alerts_for_risk(rid),
        open_response_count: self.count_open_responses_for_risk(rid),
        linked_control_count: self.count_linked_controls_for_risk(rid),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  rec
}

///|
/// Resolve a risk by id, code, or preserved alias_code within user's domain scope.
pub fn Store::find_risk_by_code_or_alias(
  self : Store,
  user : AuthUser,
  code_or_alias : String,
) -> RiskRecord? {
  let key = code_or_alias.trim().to_owned()
  if key == "" {
    return None
  }
  let s1 = prepare_stmt(
    self.conn,
    "SELECT id, status, merged_into FROM risks WHERE workspace_id = ?1 AND (id = ?2 OR code = ?2) LIMIT 1",
  ) catch {
    _ => return None
  }
  bind_str(s1, 1, DEFAULT_WORKSPACE_ID)
  bind_str(s1, 2, key)
  let mut rid = ""
  let mut st = ""
  let mut merged_to = ""
  try {
    if s1.step() {
      rid = col_str(s1, 0)
      st = col_str(s1, 1)
      merged_to = col_str(s1, 2)
    }
  } catch {
    _ => ()
  }
  finish_stmt(s1)
  // If looked up by old code (not direct ID) of a merged risk, resolve to the merged target via alias chain
  if rid != "" && st == "merged" && merged_to != "" && key != rid {
    rid = merged_to
  }
  if rid == "" {
    let s2 = prepare_stmt(
      self.conn,
      "SELECT risk_id FROM risk_aliases WHERE workspace_id = ?1 AND alias_code = ?2 LIMIT 1",
    ) catch {
      _ => return None
    }
    bind_str(s2, 1, DEFAULT_WORKSPACE_ID)
    bind_str(s2, 2, key)
    try {
      if s2.step() {
        rid = col_str(s2, 0)
      }
    } catch {
      _ => ()
    }
    finish_stmt(s2)
  }
  if rid == "" {
    return None
  }
  match self.get_risk_by_id(rid) {
    Some(r) if user.can_access_domain(r.domain_id) => Some(r)
    _ => None
  }
}

///|
pub fn Store::list_risks(
  self : Store,
  user : AuthUser,
  status~ : String = "",
  category~ : String = "",
  band~ : String = "",
  owner_id~ : Int32 = 0,
  period~ : String = "",
  q~ : String = "",
  limit~ : Int32 = 100,
) -> Array[RiskRecord] {
  let out : Array[RiskRecord] = []
  let stmt = if user.domain_id == "*" {
    prepare_stmt(
      self.conn,
      "SELECT id FROM risks WHERE workspace_id = ?1 ORDER BY CASE status WHEN 'active' THEN 1 WHEN 'monitoring' THEN 2 WHEN 'draft' THEN 3 WHEN 'closed' THEN 4 ELSE 5 END, updated_at DESC",
    ) catch {
      _ => return out
    }
  } else {
    prepare_stmt(
      self.conn,
      "SELECT id FROM risks WHERE workspace_id = ?1 AND domain_id = ?2 ORDER BY CASE status WHEN 'active' THEN 1 WHEN 'monitoring' THEN 2 WHEN 'draft' THEN 3 WHEN 'closed' THEN 4 ELSE 5 END, updated_at DESC",
    ) catch {
      _ => return out
    }
  }
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  if user.domain_id != "*" {
    bind_str(stmt, 2, user.domain_id)
  }
  let ids : Array[String] = []
  try {
    while stmt.step() {
      ids.push(col_str(stmt, 0))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)

  let ql = q.trim().to_owned().to_lower()
  let cap = if limit <= 0 || limit > 100 { 100 } else { limit }
  for rid in ids {
    if out.length() >= cap {
      break
    }
    match self.get_risk_by_id(rid) {
      None => ()
      Some(r) => {
        if status != "" && status != "all" && r.status != status {
          continue
        }
        if category != "" && category != "all" && r.category != category {
          continue
        }
        if owner_id > 0 && r.owner_id != owner_id {
          continue
        }
        if period != "" && period != "all" && r.applicable_period != period {
          continue
        }
        if band != "" && band != "all" {
          let rb = match r.latest_assessment {
            Some(a) => a.residual_band
            None => "unassessed"
          }
          if rb != band {
            continue
          }
        }
        if ql != "" {
          let mut matched = r.code.to_lower().contains(ql) ||
            r.title.to_lower().contains(ql) ||
            r.cause.to_lower().contains(ql) ||
            r.consequence.to_lower().contains(ql) ||
            r.owner_name.to_lower().contains(ql)
          if !matched {
            for al in r.aliases {
              if al.to_lower().contains(ql) {
                matched = true
                break
              }
            }
          }
          if !matched {
            continue
          }
        }
        out.push(r)
      }
    }
  }
  out
}

///|
pub fn Store::create_risk_draft(
  self : Store,
  user : AuthUser,
  body : Map[String, Json],
  req_id : String,
) -> RiskRecord raise @plugin_kit.ApiFail {
  let title = json_str(body, "title", "").trim().to_owned()
  let objective = json_str(body, "objective", "").trim().to_owned()
  let event_desc = json_str(body, "eventDesc", "").trim().to_owned()
  let cause = json_str(body, "cause", "").trim().to_owned()
  let consequence = json_str(body, "consequence", "").trim().to_owned()
  if title == "" || event_desc == "" || cause == "" || consequence == "" {
    raise @plugin_kit.BadRequest(
      "RISK_STATEMENT_INCOMPLETE",
      "风险标题、风险事件、成因与后果均为必填项",
    )
  }
  let category = json_str(body, "category", "supply_chain").trim().to_owned()
  let entity_name = json_str(
    body,
    "entityName",
    self.kv_get("org_name", "澄川食品"),
  )
    .trim()
    .to_owned()
  let source_ref = json_str(body, "sourceRef", "").trim().to_owned()
  let applicable_period = json_str(body, "applicablePeriod", "2027-Q1")
    .trim()
    .to_owned()
  let req_domain = json_str(body, "domainId", "").trim().to_owned()
  let domain_id = if user.domain_id == "*" {
    if req_domain == "" { DEFAULT_DOMAIN_ID } else { req_domain }
  } else {
    if req_domain != "" && req_domain != user.domain_id {
      raise @plugin_kit.Forbidden("无权跨业务域建册")
    }
    user.domain_id
  }
  let owner_id = json_int(body, "ownerId", 0)
  let owner_name = json_str(body, "ownerName", "").trim().to_owned()
  let mut code = json_str(body, "code", "").trim().to_owned()
  if code == "" {
    let cnt = scalar_i64(self.conn, "SELECT COUNT(*) FROM risks") + 1L
    code = "FX-00\{cnt}"
  }

  let id = self.next_id("rsk")
  let now = now_iso_utc()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO risks(id, workspace_id, domain_id, code, title, objective, event_desc, cause, consequence, category, entity_name, source_ref, applicable_period, owner_id, owner_name, status, merged_into, row_version, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,'draft','',1,?16,?17)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, domain_id)
  bind_str(stmt, 4, code)
  bind_str(stmt, 5, title)
  bind_str(stmt, 6, objective)
  bind_str(stmt, 7, event_desc)
  bind_str(stmt, 8, cause)
  bind_str(stmt, 9, consequence)
  bind_str(stmt, 10, category)
  bind_str(stmt, 11, entity_name)
  bind_str(stmt, 12, source_ref)
  bind_str(stmt, 13, applicable_period)
  bind_int(stmt, 14, owner_id)
  bind_str(stmt, 15, owner_name)
  bind_str(stmt, 16, now)
  bind_str(stmt, 17, now)
  try {
    while stmt.step() {
      ()
    }
    stmt.finalize() catch { _ => () }
  } catch {
    _ => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Conflict("RISK_CODE_DUPLICATE", "同业务域风险编号已存在: \{code}")
    }
  }

  let rec = match self.get_risk_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Failed to reload risk")
  }
  self.append_audit(
    domain_id,
    "risk",
    id,
    user.userid,
    user.nickname,
    "create_draft",
    "{}",
    rec.to_json().stringify(),
    "新建风险草稿",
    "api",
    req_id,
  )
  rec
}

///|
pub fn Store::update_risk_draft(
  self : Store,
  user : AuthUser,
  id : String,
  body : Map[String, Json],
  req_id : String,
) -> RiskRecord raise @plugin_kit.ApiFail {
  let cur = match self.get_risk_by_id(id) {
    Some(r) if user.can_access_domain(r.domain_id) => r
    _ => raise @plugin_kit.NotFound("风险记录不存在")
  }
  if cur.status != "draft" {
    raise @plugin_kit.Conflict(
      "RISK_NOT_DRAFT",
      "仅草稿态风险可直接修改，已生效风险请通过新评估或控制变更维护",
    )
  }
  let expected = json_int(body, "expectedVersion", 0)
  if expected > 0 && cur.row_version != expected {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "风险版本冲突，请刷新后重试")
  }
  let title = json_str(body, "title", cur.title).trim().to_owned()
  let objective = json_str(body, "objective", cur.objective).trim().to_owned()
  let event_desc = json_str(body, "eventDesc", cur.event_desc).trim().to_owned()
  let cause = json_str(body, "cause", cur.cause).trim().to_owned()
  let consequence = json_str(body, "consequence", cur.consequence)
    .trim()
    .to_owned()
  let category = json_str(body, "category", cur.category).trim().to_owned()
  let entity_name = json_str(body, "entityName", cur.entity_name)
    .trim()
    .to_owned()
  let applicable_period = json_str(
    body,
    "applicablePeriod",
    cur.applicable_period,
  )
    .trim()
    .to_owned()
  let owner_id = json_int(body, "ownerId", cur.owner_id)
  let owner_name = json_str(body, "ownerName", cur.owner_name).trim().to_owned()
  if title == "" || event_desc == "" || cause == "" || consequence == "" {
    raise @plugin_kit.BadRequest(
      "RISK_STATEMENT_INCOMPLETE",
      "风险标题、事件、成因与后果不能为空",
    )
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE risks SET title=?1, objective=?2, event_desc=?3, cause=?4, consequence=?5, category=?6, entity_name=?7, applicable_period=?8, owner_id=?9, owner_name=?10, row_version=row_version+1, updated_at=?11 WHERE id=?12 AND row_version=?13",
  )
  bind_str(stmt, 1, title)
  bind_str(stmt, 2, objective)
  bind_str(stmt, 3, event_desc)
  bind_str(stmt, 4, cause)
  bind_str(stmt, 5, consequence)
  bind_str(stmt, 6, category)
  bind_str(stmt, 7, entity_name)
  bind_str(stmt, 8, applicable_period)
  bind_int(stmt, 9, owner_id)
  bind_str(stmt, 10, owner_name)
  bind_str(stmt, 11, now_iso_utc())
  bind_str(stmt, 12, cur.id)
  bind_int(stmt, 13, cur.row_version)
  step_and_finalize(stmt)

  let updated = match self.get_risk_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Failed to reload risk")
  }
  self.append_audit(
    cur.domain_id,
    "risk",
    id,
    user.userid,
    user.nickname,
    "update_draft",
    cur.to_json().stringify(),
    updated.to_json().stringify(),
    "更新风险草稿",
    "api",
    req_id,
  )
  updated
}

///|
pub fn Store::activate_risk(
  self : Store,
  user : AuthUser,
  id : String,
  expected_version : Int32,
  req_id : String,
) -> RiskRecord raise @plugin_kit.ApiFail {
  if !user.can_manage_risks() {
    raise @plugin_kit.Forbidden("无权激活风险")
  }
  let cur = match self.get_risk_by_id(id) {
    Some(r) if user.can_access_domain(r.domain_id) => r
    _ => raise @plugin_kit.NotFound("风险记录不存在")
  }
  if cur.status != "draft" {
    raise @plugin_kit.Conflict("RISK_NOT_DRAFT", "仅草稿风险可激活")
  }
  if expected_version > 0 && cur.row_version != expected_version {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "风险版本冲突")
  }
  if cur.owner_id <= 0 {
    raise @plugin_kit.BadRequest(
      "OWNER_REQUIRED",
      "激活风险前必须指定业务风险责任人",
    )
  }
  if cur.cause == "" || cur.consequence == "" || cur.event_desc == "" {
    raise @plugin_kit.BadRequest(
      "RISK_STATEMENT_INCOMPLETE",
      "风险事件、成因与后果未填写完整",
    )
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE risks SET status='active', row_version=row_version+1, updated_at=?1 WHERE id=?2 AND row_version=?3",
  )
  bind_str(stmt, 1, now_iso_utc())
  bind_str(stmt, 2, cur.id)
  bind_int(stmt, 3, cur.row_version)
  step_and_finalize(stmt)

  let updated = match self.get_risk_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Failed to reload risk")
  }
  self.append_audit(
    cur.domain_id,
    "risk",
    id,
    user.userid,
    user.nickname,
    "activate",
    cur.to_json().stringify(),
    updated.to_json().stringify(),
    "激活风险进入有效台账",
    "api",
    req_id,
  )
  updated
}

///|
/// Merge source risk into target risk:
/// - Rejects self-merge, already-merged risks, cross-domain merges, and any cycle (A->B then B->A) (RI-06)
/// - Preserves source code & existing aliases on target risk
/// - Migrates linked controls, indicators, and responses without duplication
pub fn Store::merge_risks(
  self : Store,
  user : AuthUser,
  source_id : String,
  target_id : String,
  reason : String,
  expected_version : Int32,
  req_id : String,
) -> (RiskRecord, RiskRecord) raise @plugin_kit.ApiFail {
  if !user.can_manage_settings() {
    raise @plugin_kit.Forbidden("仅风险管理员可执行风险合并")
  }
  if source_id == target_id {
    raise @plugin_kit.Conflict("MERGE_CYCLE", "不能将风险合并到其自身")
  }
  let src = match self.get_risk_by_id(source_id) {
    Some(r) if user.can_access_domain(r.domain_id) => r
    _ => raise @plugin_kit.NotFound("源风险不存在")
  }
  let dst = match self.get_risk_by_id(target_id) {
    Some(r) if user.can_access_domain(r.domain_id) => r
    _ => raise @plugin_kit.NotFound("目标风险不存在")
  }
  if src.domain_id != dst.domain_id {
    raise @plugin_kit.Forbidden("禁止跨业务域合并风险")
  }
  if expected_version > 0 && src.row_version != expected_version {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "风险版本冲突")
  }
  // Cycle & terminal state guard (RI-06: after A->B, reject B->A and reject merging into merged target)
  if dst.status == "merged" || dst.merged_into != "" {
    // Check specifically if dst was merged into src (direct or transitive cycle)
    let mut walk = dst.merged_into
    let mut depth = 0
    while walk != "" && depth < 32 {
      if walk == src.id {
        raise @plugin_kit.Conflict(
          "MERGE_CYCLE",
          "检测到循环合并（目标风险已合并入源风险链路），已拒绝",
        )
      }
      walk = match self.get_risk_by_id(walk) {
        Some(n) => n.merged_into
        None => ""
      }
      depth = depth + 1
    }
    raise @plugin_kit.Conflict(
      "MERGE_TARGET_ALREADY_MERGED",
      "目标风险已处于合并终态，禁止作为合并目标",
    )
  }
  if src.status == "merged" {
    raise @plugin_kit.Conflict("SOURCE_ALREADY_MERGED", "源风险已合并，不可重复合并")
  }
  let clean_reason = reason.trim().to_owned()
  if clean_reason == "" {
    raise @plugin_kit.BadRequest("MERGE_REASON_REQUIRED", "合并风险必须填写理由")
  }

  let now = now_iso_utc()
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    // Mark source as merged
    let s1 = prepare_stmt(
      self.conn,
      "UPDATE risks SET status='merged', merged_into=?1, row_version=row_version+1, updated_at=?2 WHERE id=?3 AND row_version=?4",
    )
    bind_str(s1, 1, dst.id)
    bind_str(s1, 2, now)
    bind_str(s1, 3, src.id)
    bind_int(s1, 4, src.row_version)
    step_and_finalize(s1)

    // Preserve source code as alias on target
    let aid = self.next_id("als")
    let s2 = prepare_stmt(
      self.conn,
      "INSERT OR IGNORE INTO risk_aliases(id, workspace_id, domain_id, risk_id, alias_code, source_risk_id, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7)",
    )
    bind_str(s2, 1, aid)
    bind_str(s2, 2, DEFAULT_WORKSPACE_ID)
    bind_str(s2, 3, src.domain_id)
    bind_str(s2, 4, dst.id)
    bind_str(s2, 5, src.code)
    bind_str(s2, 6, src.id)
    bind_str(s2, 7, now)
    step_and_finalize(s2)

    // Repoint any existing aliases of src to dst
    let s3 = prepare_stmt(
      self.conn,
      "UPDATE risk_aliases SET risk_id = ?1 WHERE risk_id = ?2",
    )
    bind_str(s3, 1, dst.id)
    bind_str(s3, 2, src.id)
    step_and_finalize(s3)

    // Migrate control links without duplicating
    let s4 = prepare_stmt(
      self.conn,
      "INSERT OR IGNORE INTO risk_controls(risk_id, control_id, coverage_note, created_at) SELECT ?1, control_id, coverage_note, ?2 FROM risk_controls WHERE risk_id = ?3",
    )
    bind_str(s4, 1, dst.id)
    bind_str(s4, 2, now)
    bind_str(s4, 3, src.id)
    step_and_finalize(s4)

    // Migrate indicator links without duplicating
    let s5 = prepare_stmt(
      self.conn,
      "INSERT OR IGNORE INTO risk_indicators(risk_id, indicator_id, created_at) SELECT ?1, indicator_id, ?2 FROM risk_indicators WHERE risk_id = ?3",
    )
    bind_str(s5, 1, dst.id)
    bind_str(s5, 2, now)
    bind_str(s5, 3, src.id)
    step_and_finalize(s5)

    // Migrate responses to target risk
    let s6 = prepare_stmt(
      self.conn,
      "UPDATE responses SET risk_id = ?1, updated_at = ?2 WHERE risk_id = ?3",
    )
    bind_str(s6, 1, dst.id)
    bind_str(s6, 2, now)
    bind_str(s6, 3, src.id)
    step_and_finalize(s6)

    let s7 = prepare_stmt(
      self.conn,
      "UPDATE risks SET row_version=row_version+1, updated_at=?1 WHERE id=?2",
    )
    bind_str(s7, 1, now)
    bind_str(s7, 2, dst.id)
    step_and_finalize(s7)

    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  let new_src = match self.get_risk_by_id(source_id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Failed to reload source risk")
  }
  let new_dst = match self.get_risk_by_id(target_id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Failed to reload target risk")
  }
  self.append_audit(
    src.domain_id,
    "risk",
    source_id,
    user.userid,
    user.nickname,
    "merge",
    src.to_json().stringify(),
    new_dst.to_json().stringify(),
    clean_reason,
    "api",
    req_id,
  )
  (new_src, new_dst)
}

///|
/// Check blockers before closing a risk (RI-06: active alerts or unverified responses block closure).
pub fn Store::close_risk_blockers(
  self : Store,
  risk_id : String,
) -> Array[Json] {
  let blockers : Array[Json] = []
  let s1 = prepare_stmt(
    self.conn,
    "SELECT a.id, i.code, i.name, a.state, a.opened_period FROM alerts a INNER JOIN indicators i ON i.id = a.indicator_id INNER JOIN risk_indicators ri ON ri.indicator_id = a.indicator_id WHERE ri.risk_id = ?1 AND a.state IN ('open','acknowledged')",
  ) catch {
    _ => return blockers
  }
  bind_str(s1, 1, risk_id)
  try {
    while s1.step() {
      let m : Map[String, Json] = Map([])
      m["type"] = Json::string("active_alert")
      m["id"] = Json::string(col_str(s1, 0))
      m["code"] = Json::string(col_str(s1, 1))
      m["title"] = Json::string(col_str(s1, 2))
      m["state"] = Json::string(col_str(s1, 3))
      m["period"] = Json::string(col_str(s1, 4))
      blockers.push(Json::object(m))
    }
  } catch {
    _ => ()
  }
  finish_stmt(s1)

  let s2 = prepare_stmt(
    self.conn,
    "SELECT id, title, status, due_date FROM responses WHERE risk_id = ?1 AND status != 'verified'",
  ) catch {
    _ => return blockers
  }
  bind_str(s2, 1, risk_id)
  try {
    while s2.step() {
      let m : Map[String, Json] = Map([])
      m["type"] = Json::string("unverified_response")
      m["id"] = Json::string(col_str(s2, 0))
      m["title"] = Json::string(col_str(s2, 1))
      m["state"] = Json::string(col_str(s2, 2))
      m["dueDate"] = Json::string(col_str(s2, 3))
      blockers.push(Json::object(m))
    }
  } catch {
    _ => ()
  }
  finish_stmt(s2)
  blockers
}

///|
pub fn Store::close_risk(
  self : Store,
  user : AuthUser,
  risk_id : String,
  reason : String,
  expected_version : Int32,
  req_id : String,
) -> (RiskRecord?, Array[Json]) raise @plugin_kit.ApiFail {
  if !user.can_review() {
    raise @plugin_kit.Forbidden("关闭风险需经独立复核人或管理员确认")
  }
  let cur = match self.get_risk_by_id(risk_id) {
    Some(r) if user.can_access_domain(r.domain_id) => r
    _ => raise @plugin_kit.NotFound("风险记录不存在")
  }
  if cur.status != "active" && cur.status != "monitoring" {
    raise @plugin_kit.Conflict("RISK_CANNOT_CLOSE", "当前风险状态不支持关闭")
  }
  if expected_version > 0 && cur.row_version != expected_version {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "风险版本冲突")
  }
  let blockers = self.close_risk_blockers(risk_id)
  if blockers.length() > 0 {
    return (None, blockers)
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE risks SET status='closed', row_version=row_version+1, updated_at=?1 WHERE id=?2 AND row_version=?3",
  )
  bind_str(stmt, 1, now_iso_utc())
  bind_str(stmt, 2, cur.id)
  bind_int(stmt, 3, cur.row_version)
  step_and_finalize(stmt)

  let updated = match self.get_risk_by_id(risk_id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Failed to reload risk")
  }
  self.append_audit(
    cur.domain_id,
    "risk",
    risk_id,
    user.userid,
    user.nickname,
    "close",
    cur.to_json().stringify(),
    updated.to_json().stringify(),
    if reason.trim().to_owned() == "" { "应对已验证且无活跃警报，关闭风险" } else { reason },
    "api",
    req_id,
  )
  (Some(updated), [])
}

///|
pub fn Store::reopen_risk(
  self : Store,
  user : AuthUser,
  risk_id : String,
  reason : String,
  expected_version : Int32,
  req_id : String,
) -> RiskRecord raise @plugin_kit.ApiFail {
  if !user.can_manage_risks() && !user.can_review() {
    raise @plugin_kit.Forbidden("无权复开已关闭风险")
  }
  let cur = match self.get_risk_by_id(risk_id) {
    Some(r) if user.can_access_domain(r.domain_id) => r
    _ => raise @plugin_kit.NotFound("风险记录不存在")
  }
  if cur.status != "closed" {
    raise @plugin_kit.Conflict("RISK_NOT_CLOSED", "仅已关闭风险支持复开")
  }
  if expected_version > 0 && cur.row_version != expected_version {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "风险版本冲突")
  }
  let clean = reason.trim().to_owned()
  if clean == "" {
    raise @plugin_kit.BadRequest("REOPEN_REASON_REQUIRED", "复开风险必须说明复发原因")
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE risks SET status='active', row_version=row_version+1, updated_at=?1 WHERE id=?2 AND row_version=?3",
  )
  bind_str(stmt, 1, now_iso_utc())
  bind_str(stmt, 2, cur.id)
  bind_int(stmt, 3, cur.row_version)
  step_and_finalize(stmt)

  let updated = match self.get_risk_by_id(risk_id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Failed to reload risk")
  }
  self.append_audit(
    cur.domain_id,
    "risk",
    risk_id,
    user.userid,
    user.nickname,
    "reopen",
    cur.to_json().stringify(),
    updated.to_json().stringify(),
    clean,
    "api",
    req_id,
  )
  updated
}

///|
/// Check whether the given risk has valid independently-passed control evidence
/// (optionally narrowed to provided control_ids).
pub fn Store::has_passed_control_evidence(
  self : Store,
  risk_id : String,
  control_ids : Array[String],
) -> (Bool, Array[String]) {
  let passed_controls : Array[String] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT DISTINCT rc.control_id FROM risk_controls rc INNER JOIN control_runs cr ON cr.control_id = rc.control_id WHERE rc.risk_id = ?1 AND cr.status = 'passed'",
  ) catch {
    _ => return (false, passed_controls)
  }
  bind_str(stmt, 1, risk_id)
  try {
    while stmt.step() {
      let cid = col_str(stmt, 0)
      if control_ids.length() == 0 || control_ids.contains(cid) {
        passed_controls.push(cid)
      }
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  (passed_controls.length() > 0, passed_controls)
}

///|
fn Store::resolve_matrix_for_assessment(
  self : Store,
  domain_id : String,
  req_matrix_id : String,
) -> MatrixVersionRecord raise @plugin_kit.ApiFail {
  if req_matrix_id != "" {
    match self.get_matrix_by_id(req_matrix_id) {
      Some(m) if m.domain_id == domain_id && m.status != "draft" => return m
      _ =>
        raise @plugin_kit.BadRequest(
          "INVALID_MATRIX_VERSION",
          "指定矩阵版本不存在、跨业务域或尚未发布",
        )
    }
  }
  match self.get_active_matrix_for_domain(domain_id) {
    Some(m) => m
    None =>
      raise @plugin_kit.BadRequest(
        "NO_ACTIVE_MATRIX",
        "当前业务域尚无已发布的风险矩阵版本",
      )
  }
}

///|
/// Preview inherent/residual scoring, max-impact aggregation, appetite breach,
/// and control evidence readiness (RI-01).
pub fn Store::preview_assessment(
  self : Store,
  user : AuthUser,
  risk_id : String,
  body : Map[String, Json],
) -> Json raise @plugin_kit.ApiFail {
  let risk = match self.get_risk_by_id(risk_id) {
    Some(r) if user.can_access_domain(r.domain_id) => r
    _ => raise @plugin_kit.NotFound("风险记录不存在")
  }
  let mtx = self.resolve_matrix_for_assessment(
    risk.domain_id,
    json_str(body, "matrixVersionId", "").trim().to_owned(),
  )
  let bands = parse_matrix_bands(mtx.bands_json)

  let in_l = clamp_1_5(json_int(body, "inherentL", 1))
  let in_i_base = clamp_1_5(json_int(body, "inherentI", 1))
  let imp_fin = json_int(body, "impactFinance", in_i_base)
  let imp_comp = json_int(body, "impactCompliance", in_i_base)
  let imp_ops = json_int(body, "impactOperations", in_i_base)
  let in_i = aggregate_impact_max(in_i_base, imp_fin, imp_comp, imp_ops)
  let in_score = in_l * in_i
  let in_band = compute_band(in_score, bands)

  let res_l = clamp_1_5(json_int(body, "residualL", in_l))
  let res_i_base = clamp_1_5(json_int(body, "residualI", in_i))
  let r_fin = json_int(body, "residualImpactFinance", res_i_base)
  let r_comp = json_int(body, "residualImpactCompliance", res_i_base)
  let r_ops = json_int(body, "residualImpactOperations", res_i_base)
  let res_i = aggregate_impact_max(res_i_base, r_fin, r_comp, r_ops)
  let res_score = res_l * res_i
  let res_band = compute_band(res_score, bands)

  let control_ids = json_str_array(body, "controlIds")
  let rationale = json_str(body, "rationale", "").trim().to_owned()
  let (has_passed, passed_cids) = self.has_passed_control_evidence(
    risk.id,
    control_ids,
  )

  let warnings : Array[Json] = []
  let mut can_submit = true
  if rationale == "" {
    warnings.push(Json::string("缺少评估理由说明（rationale 必填）"))
    can_submit = false
  }
  if res_score < in_score && !has_passed {
    warnings.push(
      Json::string(
        "剩余评分低于固有评分，但缺少独立测试通过的控制有效性依据，送审将被拒绝",
      ),
    )
    can_submit = false
  }
  let mut appetite_exceeded = false
  let mut appetite_max_band = ""
  for rule in mtx.appetite_rules {
    if rule.category == risk.category {
      appetite_max_band = rule.maximum_band
      if band_rank(res_band) > band_rank(rule.maximum_band) {
        appetite_exceeded = true
      }
    }
  }

  let out : Map[String, Json] = Map([])
  out["riskId"] = Json::string(risk.id)
  out["matrixVersionId"] = Json::string(mtx.id)
  out["matrixCode"] = Json::string(mtx.code)
  out["matrixVersionNo"] = Json::number(mtx.version_no.to_double())
  out["aggregation"] = Json::string(mtx.aggregation)
  out["inherentL"] = Json::number(in_l.to_double())
  out["inherentI"] = Json::number(in_i.to_double())
  out["inherentScore"] = Json::number(in_score.to_double())
  out["inherentBand"] = Json::string(in_band)
  out["residualL"] = Json::number(res_l.to_double())
  out["residualI"] = Json::number(res_i.to_double())
  out["residualScore"] = Json::number(res_score.to_double())
  out["residualBand"] = Json::string(res_band)
  out["hasPassedControlEvidence"] = Json::boolean(has_passed)
  out["passedControlIds"] = Json::array(
    passed_cids.map(fn(s) { Json::string(s) }),
  )
  out["appetiteMaxBand"] = Json::string(appetite_max_band)
  out["appetiteExceeded"] = Json::boolean(appetite_exceeded)
  out["canSubmit"] = Json::boolean(can_submit)
  out["missingEvidenceWarnings"] = Json::array(warnings)
  Json::object(out)
}

///|
pub fn Store::save_assessment_draft(
  self : Store,
  user : AuthUser,
  risk_id : String,
  body : Map[String, Json],
  req_id : String,
) -> AssessmentRecord raise @plugin_kit.ApiFail {
  let risk = match self.get_risk_by_id(risk_id) {
    Some(r) if user.can_access_domain(r.domain_id) => r
    _ => raise @plugin_kit.NotFound("风险记录不存在")
  }
  if risk.status == "merged" {
    raise @plugin_kit.Conflict("RISK_MERGED", "已合并风险不可新增评估，请在目标风险下评估")
  }
  let period = json_str(body, "period", "2027-Q1").trim().to_owned()
  if period == "" {
    raise @plugin_kit.BadRequest("PERIOD_REQUIRED", "评估期不能为空")
  }
  let mtx = self.resolve_matrix_for_assessment(
    risk.domain_id,
    json_str(body, "matrixVersionId", "").trim().to_owned(),
  )
  let bands = parse_matrix_bands(mtx.bands_json)

  let in_l = clamp_1_5(json_int(body, "inherentL", 1))
  let in_i_base = clamp_1_5(json_int(body, "inherentI", 1))
  let imp_fin = clamp_1_5(json_int(body, "impactFinance", in_i_base))
  let imp_comp = clamp_1_5(json_int(body, "impactCompliance", in_i_base))
  let imp_ops = clamp_1_5(json_int(body, "impactOperations", in_i_base))
  let in_i = aggregate_impact_max(in_i_base, imp_fin, imp_comp, imp_ops)
  let in_score = in_l * in_i
  let in_band = compute_band(in_score, bands)

  let res_l = clamp_1_5(json_int(body, "residualL", in_l))
  let res_i_base = clamp_1_5(json_int(body, "residualI", in_i))
  let r_fin = clamp_1_5(json_int(body, "residualImpactFinance", res_i_base))
  let r_comp = clamp_1_5(json_int(body, "residualImpactCompliance", res_i_base))
  let r_ops = clamp_1_5(json_int(body, "residualImpactOperations", res_i_base))
  let res_i = aggregate_impact_max(res_i_base, r_fin, r_comp, r_ops)
  let res_score = res_l * res_i
  let res_band = compute_band(res_score, bands)

  let control_ids = json_str_array(body, "controlIds")
  let evidence_ids = json_str_array(body, "evidenceIds")
  let rationale = json_str(body, "rationale", "").trim().to_owned()

  let s_rev = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(revision_no), 0) FROM assessments WHERE workspace_id = ?1 AND risk_id = ?2 AND period = ?3",
  )
  bind_str(s_rev, 1, DEFAULT_WORKSPACE_ID)
  bind_str(s_rev, 2, risk.id)
  bind_str(s_rev, 3, period)
  let mut max_rev : Int32 = 0
  try {
    if s_rev.step() {
      max_rev = col_int(s_rev, 0)
    }
  } catch {
    _ => ()
  }
  finish_stmt(s_rev)
  let next_rev = max_rev + 1

  let id = self.next_id("asm")
  let now = now_iso_utc()
  let c_json = Json::array(control_ids.map(fn(s) { Json::string(s) })).stringify()
  let e_json = Json::array(evidence_ids.map(fn(s) { Json::string(s) })).stringify()

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO assessments(id, workspace_id, domain_id, risk_id, period, revision_no, matrix_version_id, inherent_l, inherent_i, inherent_score, inherent_band, impact_finance, impact_compliance, impact_operations, residual_l, residual_i, residual_score, residual_band, residual_impact_finance, residual_impact_compliance, residual_impact_operations, control_ids_json, evidence_ids_json, rationale, assessor_id, assessor_name, reviewer_id, reviewer_name, review_comment, status, row_version, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24,?25,?26,0,'','','draft',1,?27,?28)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, risk.domain_id)
  bind_str(stmt, 4, risk.id)
  bind_str(stmt, 5, period)
  bind_int(stmt, 6, next_rev)
  bind_str(stmt, 7, mtx.id)
  bind_int(stmt, 8, in_l)
  bind_int(stmt, 9, in_i)
  bind_int(stmt, 10, in_score)
  bind_str(stmt, 11, in_band)
  bind_int(stmt, 12, imp_fin)
  bind_int(stmt, 13, imp_comp)
  bind_int(stmt, 14, imp_ops)
  bind_int(stmt, 15, res_l)
  bind_int(stmt, 16, res_i)
  bind_int(stmt, 17, res_score)
  bind_str(stmt, 18, res_band)
  bind_int(stmt, 19, r_fin)
  bind_int(stmt, 20, r_comp)
  bind_int(stmt, 21, r_ops)
  bind_str(stmt, 22, c_json)
  bind_str(stmt, 23, e_json)
  bind_str(stmt, 24, rationale)
  bind_int(stmt, 25, user.userid)
  bind_str(stmt, 26, user.nickname)
  bind_str(stmt, 27, now)
  bind_str(stmt, 28, now)
  step_and_finalize(stmt)

  let rec = match self.get_assessment_by_id(id) {
    Some(a) => a
    None => raise @plugin_kit.Internal("Failed to reload assessment")
  }
  self.append_audit(
    risk.domain_id,
    "assessment",
    id,
    user.userid,
    user.nickname,
    "save_draft",
    "{}",
    rec.to_json().stringify(),
    "保存风险评估草稿（锁定矩阵版本）",
    "api",
    req_id,
  )
  rec
}

///|
/// Submit assessment draft for independent review (RI-01):
/// - Requires non-empty rationale
/// - If residual_score < inherent_score, strictly requires independently passed control evidence!
pub fn Store::submit_assessment(
  self : Store,
  user : AuthUser,
  id : String,
  expected_version : Int32,
  req_id : String,
) -> AssessmentRecord raise @plugin_kit.ApiFail {
  if !user.can_manage_risks() {
    raise @plugin_kit.Forbidden("无权提交风险评估")
  }
  let cur = match self.get_assessment_by_id(id) {
    Some(a) if user.can_access_domain(a.domain_id) => a
    _ => raise @plugin_kit.NotFound("评估记录不存在")
  }
  if cur.status != "draft" {
    raise @plugin_kit.Conflict("ASSESSMENT_NOT_DRAFT", "仅草稿状态评估允许送审")
  }
  if expected_version > 0 && cur.row_version != expected_version {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "评估版本冲突")
  }
  if cur.rationale.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest(
      "RATIONALE_REQUIRED",
      "提交评估必须填写评估理由",
    )
  }
  let cids = parse_string_list_json(cur.control_ids_json)
  let (has_passed, _) = self.has_passed_control_evidence(cur.risk_id, cids)
  if cur.residual_score < cur.inherent_score && !has_passed {
    raise @plugin_kit.BadRequest(
      "CONTROL_EVIDENCE_REQUIRED",
      "缺少独立测试通过的控制有效性依据，剩余评估不得低于固有分数送审",
    )
  }

  let stmt = prepare_stmt(
    self.conn,
    "UPDATE assessments SET status='submitted', assessor_id=?1, assessor_name=?2, row_version=row_version+1, updated_at=?3 WHERE id=?4 AND row_version=?5",
  )
  bind_int(stmt, 1, user.userid)
  bind_str(stmt, 2, user.nickname)
  bind_str(stmt, 3, now_iso_utc())
  bind_str(stmt, 4, cur.id)
  bind_int(stmt, 5, cur.row_version)
  step_and_finalize(stmt)

  let updated = match self.get_assessment_by_id(id) {
    Some(a) => a
    None => raise @plugin_kit.Internal("Failed to reload assessment")
  }
  self.append_audit(
    cur.domain_id,
    "assessment",
    id,
    user.userid,
    user.nickname,
    "submit",
    cur.to_json().stringify(),
    updated.to_json().stringify(),
    "提交风险评估等待独立复核",
    "api",
    req_id,
  )
  updated
}

///|
/// Independent review of a submitted assessment (RI-01):
/// - Strictly prohibits self-review (`user.userid == cur.assessor_id`) -> 403
/// - Approved assessments become immutable; transitions active risk to monitoring when control cycle exists
pub fn Store::review_assessment(
  self : Store,
  user : AuthUser,
  id : String,
  decision : String,
  comment : String,
  expected_version : Int32,
  req_id : String,
) -> AssessmentRecord raise @plugin_kit.ApiFail {
  if !user.can_review() {
    raise @plugin_kit.Forbidden("仅独立复核人可审批风险评估")
  }
  let cur = match self.get_assessment_by_id(id) {
    Some(a) if user.can_access_domain(a.domain_id) => a
    _ => raise @plugin_kit.NotFound("评估记录不存在")
  }
  if cur.status != "submitted" {
    raise @plugin_kit.Conflict("ASSESSMENT_NOT_SUBMITTED", "仅已送审评估可复核")
  }
  if expected_version > 0 && cur.row_version != expected_version {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "评估版本冲突")
  }
  // RI-01 strict separation of duties
  if cur.assessor_id > 0 && cur.assessor_id == user.userid {
    raise @plugin_kit.Forbidden(
      "自评人不可复核本人提交的风险评估（需独立复核人审批）",
    )
  }
  let clean_dec = decision.trim().to_owned()
  if clean_dec != "approve" && clean_dec != "return" {
    raise @plugin_kit.BadRequest(
      "INVALID_DECISION",
      "复核结论必须为 approve 或 return",
    )
  }
  let clean_comment = comment.trim().to_owned()
  if clean_dec == "return" && clean_comment == "" {
    raise @plugin_kit.BadRequest("RETURN_COMMENT_REQUIRED", "退回评估必须填写理由")
  }
  let next_status = if clean_dec == "approve" { "approved" } else { "returned" }
  let now = now_iso_utc()

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let s1 = prepare_stmt(
      self.conn,
      "UPDATE assessments SET status=?1, reviewer_id=?2, reviewer_name=?3, review_comment=?4, row_version=row_version+1, updated_at=?5 WHERE id=?6 AND row_version=?7",
    )
    bind_str(s1, 1, next_status)
    bind_int(s1, 2, user.userid)
    bind_str(s1, 3, user.nickname)
    bind_str(s1, 4, clean_comment)
    bind_str(s1, 5, now)
    bind_str(s1, 6, cur.id)
    bind_int(s1, 7, cur.row_version)
    step_and_finalize(s1)

    // When approved and risk is active with an established control cycle, transition to monitoring
    if next_status == "approved" {
      let s_chk = prepare_stmt(
        self.conn,
        "SELECT COUNT(*) FROM risk_controls rc INNER JOIN control_runs cr ON cr.control_id = rc.control_id WHERE rc.risk_id = ?1",
      )
      bind_str(s_chk, 1, cur.risk_id)
      let mut run_cnt = 0L
      try {
        if s_chk.step() {
          run_cnt = col_i64(s_chk, 0)
        }
      } catch {
        _ => ()
      }
      finish_stmt(s_chk)
      if run_cnt > 0L {
        let s2 = prepare_stmt(
          self.conn,
          "UPDATE risks SET status='monitoring', row_version=row_version+1, updated_at=?1 WHERE id=?2 AND status='active'",
        )
        bind_str(s2, 1, now)
        bind_str(s2, 2, cur.risk_id)
        step_and_finalize(s2)
      }
    }
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  let updated = match self.get_assessment_by_id(id) {
    Some(a) => a
    None => raise @plugin_kit.Internal("Failed to reload assessment")
  }
  self.append_audit(
    cur.domain_id,
    "assessment",
    id,
    user.userid,
    user.nickname,
    "review_" + clean_dec,
    cur.to_json().stringify(),
    updated.to_json().stringify(),
    clean_comment,
    "api",
    req_id,
  )
  updated
}
