///|
/// Success plans, milestones, scorecards, metric observations, health snapshots,
/// risk signals & recovery playbooks, renewal cycles & outcomes, portfolio metrics,
/// CSV import preview/commit, settings, and audit logs.

///|
pub fn Store::list_success_plans(
  self : Store,
  customer_id~ : String = "",
  status~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let sql = if customer_id != "" {
    "SELECT p.id, p.customer_id, c.name, p.template_version, p.goal, p.owner_id, p.owner_name, p.status, p.row_version, p.created_at, p.updated_at FROM success_plans p JOIN customers c ON c.id = p.customer_id WHERE p.customer_id = ? ORDER BY p.updated_at DESC"
  } else {
    "SELECT p.id, p.customer_id, c.name, p.template_version, p.goal, p.owner_id, p.owner_name, p.status, p.row_version, p.created_at, p.updated_at FROM success_plans p JOIN customers c ON c.id = p.customer_id ORDER BY p.updated_at DESC"
  }
  let stmt = prepare_stmt(self.conn, sql)
  if customer_id != "" {
    bind_str(stmt, 1, customer_id)
  }
  let plans : Array[Json] = []
  try {
    while stmt.step() {
      let pid = col_str(stmt, 0)
      let st = col_str(stmt, 7)
      if status != "" && status != "all" && st != status {
        continue
      }
      let mstmt = prepare_stmt(
        self.conn,
        "SELECT id, milestone_key, title, baseline, target, original_due_on, due_on, status, internal_owner_id, internal_owner_name, customer_owner_name, evidence_ref, outcome_summary, variance_note, linked_task_id, submitted_by, submitted_by_name, submitted_at, verified_by, verified_by_name, verified_at, extension_count, extension_reason, row_version FROM milestones WHERE plan_id = ? ORDER BY due_on ASC, id ASC",
      )
      bind_str(mstmt, 1, pid)
      let ms_list : Array[Json] = []
      while mstmt.step() {
        let mm : Map[String, Json] = Map([])
        mm["id"] = Json::string(col_str(mstmt, 0))
        mm["plan_id"] = Json::string(pid)
        mm["key"] = Json::string(col_str(mstmt, 1))
        mm["title"] = Json::string(col_str(mstmt, 2))
        mm["baseline"] = Json::string(col_str(mstmt, 3))
        mm["target"] = Json::string(col_str(mstmt, 4))
        mm["original_due_on"] = Json::string(col_str(mstmt, 5))
        mm["due_on"] = Json::string(col_str(mstmt, 6))
        mm["status"] = Json::string(col_str(mstmt, 7))
        mm["internal_owner_id"] = Json::number(col_int(mstmt, 8).to_double())
        mm["internal_owner_name"] = Json::string(col_str(mstmt, 9))
        mm["customer_owner_name"] = Json::string(col_str(mstmt, 10))
        mm["evidence_ref"] = Json::string(col_str(mstmt, 11))
        mm["outcome_summary"] = Json::string(col_str(mstmt, 12))
        mm["variance_note"] = Json::string(col_str(mstmt, 13))
        mm["linked_task_id"] = Json::string(col_str(mstmt, 14))
        mm["submitted_by"] = Json::number(col_int(mstmt, 15).to_double())
        mm["submitted_by_name"] = Json::string(col_str(mstmt, 16))
        mm["submitted_at"] = Json::string(col_str(mstmt, 17))
        mm["verified_by"] = Json::number(col_int(mstmt, 18).to_double())
        mm["verified_by_name"] = Json::string(col_str(mstmt, 19))
        mm["verified_at"] = Json::string(col_str(mstmt, 20))
        mm["extension_count"] = Json::number(col_int(mstmt, 21).to_double())
        mm["extension_reason"] = Json::string(col_str(mstmt, 22))
        mm["version"] = Json::number(col_int(mstmt, 23).to_double())
        ms_list.push(Json::object(mm))
      }
      mstmt.finalize() catch { _ => () }

      let pm : Map[String, Json] = Map([])
      pm["id"] = Json::string(pid)
      pm["customer_id"] = Json::string(col_str(stmt, 1))
      pm["customer_name"] = Json::string(col_str(stmt, 2))
      pm["template_version"] = Json::string(col_str(stmt, 3))
      pm["goal"] = Json::string(col_str(stmt, 4))
      pm["owner_id"] = Json::number(col_int(stmt, 5).to_double())
      pm["owner_name"] = Json::string(col_str(stmt, 6))
      pm["status"] = Json::string(st)
      pm["version"] = Json::number(col_int(stmt, 8).to_double())
      pm["created_at"] = Json::string(col_str(stmt, 9))
      pm["updated_at"] = Json::string(col_str(stmt, 10))
      pm["milestones"] = Json::array(ms_list)
      plans.push(Json::object(pm))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("List plans failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  Json::array(plans)
}

///|
pub fn Store::create_success_plan_draft(
  self : Store,
  customer_id : String,
  body : Map[String, Json],
  actor : AuthUser,
  idempotency_key~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let digest = payload_digest(body)
  match self.check_idempotency(idempotency_key, "create_plan:\{customer_id}", digest) {
    Some(prev) => return prev
    None => ()
  }
  let goal = json_str(body, "goal")
  if goal == "" {
    raise @plugin_kit.BadRequest("MISSING_GOAL", "成功计划目标不能为空")
  }
  let tmpl = json_str(body, "template_version", default_val="onboarding-v1")
  let pid = next_id("plan")
  let now = @plugin_kit.now_iso()
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO success_plans(id, customer_id, template_version, goal, owner_id, owner_name, status, row_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'draft', 1, ?, ?)",
  )
  bind_str(ins, 1, pid)
  bind_str(ins, 2, customer_id)
  bind_str(ins, 3, tmpl)
  bind_str(ins, 4, goal)
  bind_int(ins, 5, actor.userid)
  bind_str(ins, 6, actor.nickname)
  bind_str(ins, 7, now)
  bind_str(ins, 8, now)
  step_and_finalize(ins)

  match body.get("milestones") {
    Some(Array(arr)) =>
      for idx, item in arr {
        match item {
          Object(mm) => {
            let mid = next_id("ms")
            let key = json_str(mm, "key", default_val="ms_\{idx + 1}")
            let title = json_str(mm, "title", default_val="阶段里程碑 #\{idx + 1}")
            let baseline = json_str(mm, "baseline")
            let target = json_str(mm, "target")
            let due_on = json_str(mm, "due_on", default_val="2027-03-31")
            let mins = prepare_stmt(
              self.conn,
              "INSERT INTO milestones(id, plan_id, customer_id, milestone_key, title, baseline, target, original_due_on, due_on, status, internal_owner_id, internal_owner_name, customer_owner_name, row_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, 1, ?, ?)",
            )
            bind_str(mins, 1, mid)
            bind_str(mins, 2, pid)
            bind_str(mins, 3, customer_id)
            bind_str(mins, 4, key)
            bind_str(mins, 5, title)
            bind_str(mins, 6, baseline)
            bind_str(mins, 7, target)
            bind_str(mins, 8, due_on)
            bind_str(mins, 9, due_on)
            bind_int(mins, 10, json_int(mm, "internal_owner_id", default_val=actor.userid))
            bind_str(mins, 11, json_str(mm, "internal_owner_name", default_val=actor.nickname))
            bind_str(mins, 12, json_str(mm, "customer_owner_name"))
            bind_str(mins, 13, now)
            bind_str(mins, 14, now)
            step_and_finalize(mins)
          }
          _ => ()
        }
      }
    _ => ()
  }

  self.write_audit(actor, "plan.create_draft", "success_plan", pid, after_version=1, reason=goal)
  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(pid)
  out["customer_id"] = Json::string(customer_id)
  out["goal"] = Json::string(goal)
  out["status"] = Json::string("draft")
  let resp = Json::object(out)
  self.save_idempotency(idempotency_key, "create_plan:\{customer_id}", digest, resp)
  resp
}

///|
pub fn Store::activate_success_plan(
  self : Store,
  plan_id : String,
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  if !actor.can_operate_cs() {
    raise @plugin_kit.Forbidden("无权激活成功计划")
  }
  let chk = prepare_stmt(self.conn, "SELECT status, row_version FROM success_plans WHERE id = ?")
  bind_str(chk, 1, plan_id)
  let mut st = ""
  let mut rv = 0
  if step_row(chk) {
    st = col_str(chk, 0)
    rv = col_int(chk, 1)
  }
  chk.finalize() catch { _ => () }
  if st == "" {
    raise @plugin_kit.NotFound("未找到成功计划")
  }
  if st != "draft" {
    raise @plugin_kit.Conflict("PLAN_NOT_DRAFT", "仅草稿状态的成功计划可激活")
  }
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE success_plans SET status = 'active', row_version = row_version + 1, updated_at = ? WHERE id = ?",
  )
  bind_str(upd, 1, now)
  bind_str(upd, 2, plan_id)
  step_and_finalize(upd)
  let u2 = prepare_stmt(
    self.conn,
    "UPDATE milestones SET status = 'working', updated_at = ? WHERE plan_id = ? AND status = 'pending'",
  )
  bind_str(u2, 1, now)
  bind_str(u2, 2, plan_id)
  step_and_finalize(u2)
  self.write_audit(actor, "plan.activate", "success_plan", plan_id, before_version=rv, after_version=rv + 1)
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(plan_id)
  m["status"] = Json::string("active")
  Json::object(m)
}

///|
pub fn Store::submit_milestone(
  self : Store,
  milestone_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  if !actor.can_operate_cs() {
    raise @plugin_kit.Forbidden("无权提交里程碑成果")
  }
  let chk = prepare_stmt(
    self.conn,
    "SELECT status, evidence_ref, linked_task_id, row_version FROM milestones WHERE id = ?",
  )
  bind_str(chk, 1, milestone_id)
  let mut st = ""
  let mut old_ev = ""
  let mut old_task = ""
  let mut rv = 0
  if step_row(chk) {
    st = col_str(chk, 0)
    old_ev = col_str(chk, 1)
    old_task = col_str(chk, 2)
    rv = col_int(chk, 3)
  }
  chk.finalize() catch { _ => () }
  if st == "" {
    raise @plugin_kit.NotFound("未找到里程碑")
  }
  if st == "verified" {
    raise @plugin_kit.Conflict("ALREADY_VERIFIED", "已核验完成的里程碑不可重复提交")
  }
  let evidence_ref = json_str(body, "evidence_ref", default_val=old_ev)
  let outcome_summary = json_str(body, "outcome_summary")
  let variance_note = json_str(body, "variance_note")
  let linked_task_id = json_str(body, "linked_task_id", default_val=old_task)
  let now = @plugin_kit.now_iso()

  let upd = prepare_stmt(
    self.conn,
    "UPDATE milestones SET status = 'submitted', evidence_ref = ?, outcome_summary = ?, variance_note = ?, linked_task_id = ?, submitted_by = ?, submitted_by_name = ?, submitted_at = ?, row_version = row_version + 1, updated_at = ? WHERE id = ?",
  )
  bind_str(upd, 1, evidence_ref)
  bind_str(upd, 2, outcome_summary)
  bind_str(upd, 3, variance_note)
  bind_str(upd, 4, linked_task_id)
  bind_int(upd, 5, actor.userid)
  bind_str(upd, 6, actor.nickname)
  bind_str(upd, 7, now)
  bind_str(upd, 8, now)
  bind_str(upd, 9, milestone_id)
  step_and_finalize(upd)

  self.write_audit(
    actor,
    "milestone.submit",
    "milestone",
    milestone_id,
    before_version=rv,
    after_version=rv + 1,
    reason=outcome_summary,
  )
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(milestone_id)
  m["status"] = Json::string("submitted")
  m["evidence_ref"] = Json::string(evidence_ref)
  m["linked_task_id"] = Json::string(linked_task_id)
  m["submitted_by"] = Json::number(actor.userid.to_double())
  Json::object(m)
}

///|
/// Independent milestone verification:
/// - Approving requires non-empty verifiable outcome evidence (linked_task_id alone is insufficient!)
/// - Submitter cannot verify their own milestone (separation of duties)
pub fn Store::verify_milestone(
  self : Store,
  milestone_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  if !actor.can_review() {
    raise @plugin_kit.Forbidden("仅指定复核人或客户成功主管可执行里程碑核验")
  }
  let decision = json_str(body, "decision")
  if decision != "approve" && decision != "return" {
    raise @plugin_kit.BadRequest("INVALID_DECISION", "核验决定必须为 approve 或 return")
  }
  let chk = prepare_stmt(
    self.conn,
    "SELECT status, evidence_ref, submitted_by, row_version FROM milestones WHERE id = ?",
  )
  bind_str(chk, 1, milestone_id)
  let mut st = ""
  let mut evidence_ref = ""
  let mut submitted_by = 0
  let mut rv = 0
  if step_row(chk) {
    st = col_str(chk, 0)
    evidence_ref = col_str(chk, 1)
    submitted_by = col_int(chk, 2)
    rv = col_int(chk, 3)
  }
  chk.finalize() catch { _ => () }
  if st == "" {
    raise @plugin_kit.NotFound("未找到里程碑")
  }
  if st != "submitted" {
    raise @plugin_kit.Conflict("MILESTONE_NOT_SUBMITTED", "仅已提交状态的里程碑可进行复核")
  }
  if submitted_by > 0 && submitted_by == actor.userid {
    raise @plugin_kit.Forbidden("SELF_VERIFICATION_FORBIDDEN: 复核人与提交人必须分离，不可自提自审")
  }
  if decision == "approve" && evidence_ref.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest(
      "EVIDENCE_REQUIRED",
      "里程碑缺少可核查的成果证据（evidence_ref），仅关联已完成任务不可验证完成",
    )
  }

  let comment = json_str(body, "comment")
  let now = @plugin_kit.now_iso()
  let next_status = if decision == "approve" { "verified" } else { "working" }
  let upd = prepare_stmt(
    self.conn,
    "UPDATE milestones SET status = ?, verified_by = ?, verified_by_name = ?, verified_at = ?, variance_note = CASE WHEN ? != '' THEN ? ELSE variance_note END, row_version = row_version + 1, updated_at = ? WHERE id = ?",
  )
  bind_str(upd, 1, next_status)
  bind_int(upd, 2, actor.userid)
  bind_str(upd, 3, actor.nickname)
  bind_str(upd, 4, now)
  bind_str(upd, 5, comment)
  bind_str(upd, 6, comment)
  bind_str(upd, 7, now)
  bind_str(upd, 8, milestone_id)
  step_and_finalize(upd)

  self.write_audit(
    actor,
    "milestone.verify",
    "milestone",
    milestone_id,
    before_version=rv,
    after_version=rv + 1,
    reason="\{decision}: \{comment}",
  )
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(milestone_id)
  m["status"] = Json::string(next_status)
  m["verified_by"] = Json::number(actor.userid.to_double())
  m["verified_by_name"] = Json::string(actor.nickname)
  Json::object(m)
}

///|
/// Extend milestone due date while strictly preserving original_due_on.
pub fn Store::extend_milestone(
  self : Store,
  milestone_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  if !actor.can_operate_cs() {
    raise @plugin_kit.Forbidden("无权调整里程碑截止日期")
  }
  let new_due_on = json_str(body, "new_due_on")
  let reason = json_str(body, "reason")
  if new_due_on == "" || reason == "" {
    raise @plugin_kit.BadRequest("MISSING_EXTENSION_FIELDS", "新截止日期与延期原因为必填项")
  }
  let chk = prepare_stmt(
    self.conn,
    "SELECT original_due_on, due_on, status, extension_count, row_version FROM milestones WHERE id = ?",
  )
  bind_str(chk, 1, milestone_id)
  let mut orig_due = ""
  let mut cur_due = ""
  let mut st = ""
  let mut ext_cnt = 0
  let mut rv = 0
  if step_row(chk) {
    orig_due = col_str(chk, 0)
    cur_due = col_str(chk, 1)
    st = col_str(chk, 2)
    ext_cnt = col_int(chk, 3)
    rv = col_int(chk, 4)
  }
  chk.finalize() catch { _ => () }
  if st == "" {
    raise @plugin_kit.NotFound("未找到里程碑")
  }
  if st == "verified" {
    raise @plugin_kit.Conflict("ALREADY_VERIFIED", "已完成核验的里程碑不可延期")
  }
  if new_due_on <= cur_due {
    raise @plugin_kit.BadRequest("INVALID_EXTENSION_DATE", "延期后的截止日期必须晚于当前截止日期")
  }
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE milestones SET due_on = ?, extension_count = extension_count + 1, extension_reason = ?, row_version = row_version + 1, updated_at = ? WHERE id = ?",
  )
  bind_str(upd, 1, new_due_on)
  bind_str(upd, 2, reason)
  bind_str(upd, 3, now)
  bind_str(upd, 4, milestone_id)
  step_and_finalize(upd)

  self.write_audit(
    actor,
    "milestone.extend",
    "milestone",
    milestone_id,
    before_version=rv,
    after_version=rv + 1,
    reason="\{cur_due}->\{new_due_on} (orig=\{orig_due}): \{reason}",
  )
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(milestone_id)
  m["original_due_on"] = Json::string(orig_due)
  m["due_on"] = Json::string(new_due_on)
  m["extension_count"] = Json::number((ext_cnt + 1).to_double())
  Json::object(m)
}

///|
pub fn Store::list_scorecards(self : Store) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, segment, version_no, title, weight_activity, weight_adoption, weight_support, weight_feedback, green_min, yellow_min, freshness_activity_days, freshness_adoption_days, freshness_support_days, freshness_feedback_days, min_coverage_pct, status, published_by_name, published_at, created_at FROM scorecard_versions ORDER BY segment ASC, version_no DESC",
  )
  let items : Array[Json] = []
  try {
    while stmt.step() {
      let weights : Map[String, Json] = Map([])
      weights["activity"] = Json::number(col_int(stmt, 4).to_double())
      weights["adoption"] = Json::number(col_int(stmt, 5).to_double())
      weights["support"] = Json::number(col_int(stmt, 6).to_double())
      weights["feedback"] = Json::number(col_int(stmt, 7).to_double())
      let freshness : Map[String, Json] = Map([])
      freshness["activity"] = Json::number(col_int(stmt, 10).to_double())
      freshness["adoption"] = Json::number(col_int(stmt, 11).to_double())
      freshness["support"] = Json::number(col_int(stmt, 12).to_double())
      freshness["feedback"] = Json::number(col_int(stmt, 13).to_double())
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(stmt, 0))
      m["segment"] = Json::string(col_str(stmt, 1))
      m["version_no"] = Json::number(col_int(stmt, 2).to_double())
      m["title"] = Json::string(col_str(stmt, 3))
      m["weights"] = Json::object(weights)
      m["green_min"] = Json::number(col_int(stmt, 8).to_double())
      m["yellow_min"] = Json::number(col_int(stmt, 9).to_double())
      m["freshness_days"] = Json::object(freshness)
      m["min_coverage_pct"] = Json::number(col_int(stmt, 14).to_double())
      m["status"] = Json::string(col_str(stmt, 15))
      m["published_by_name"] = Json::string(col_str(stmt, 16))
      m["published_at"] = Json::string(col_str(stmt, 17))
      m["created_at"] = Json::string(col_str(stmt, 18))
      items.push(Json::object(m))
    }
  } catch { _ => () }
  stmt.finalize() catch { _ => () }
  Json::array(items)
}

///|
pub fn Store::create_scorecard_draft(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let segment = json_str(body, "segment", default_val="enterprise")
  if segment != "enterprise" && segment != "growth" && segment != "smb" {
    raise @plugin_kit.BadRequest("INVALID_SEGMENT", "评分卡分层仅支持 enterprise / growth / smb")
  }
  let (wa, wd, ws, wf) = match body.get("weights") {
    Some(Object(w)) =>
      (
        json_int(w, "activity", default_val=40),
        json_int(w, "adoption", default_val=25),
        json_int(w, "support", default_val=20),
        json_int(w, "feedback", default_val=15),
      )
    _ => (40, 25, 20, 15)
  }
  if wa < 0 || wd < 0 || ws < 0 || wf < 0 || wa + wd + ws + wf != 100 {
    raise @plugin_kit.BadRequest(
      "INVALID_WEIGHT_SUM",
      "评分卡四维权重必须非负且总和严格等于 100%（当前合计：\{wa + wd + ws + wf}%）",
    )
  }
  let green_min = json_int(body, "green_min", default_val=80)
  let yellow_min = json_int(body, "yellow_min", default_val=60)
  if yellow_min <= 0 || green_min <= yellow_min || green_min > 100 {
    raise @plugin_kit.BadRequest("INVALID_THRESHOLDS", "阈值设置无效：必须满足 0 < yellow_min < green_min <= 100")
  }
  let min_cov = json_int(body, "min_coverage_pct", default_val=80)
  if min_cov < 50 || min_cov > 100 {
    raise @plugin_kit.BadRequest("INVALID_MIN_COVERAGE", "最低覆盖度门禁必须在 50% 至 100% 之间")
  }
  let (fa, fd, fs, ff) = match body.get("freshness_days") {
    Some(Object(f)) =>
      (
        json_int(f, "activity", default_val=30),
        json_int(f, "adoption", default_val=30),
        json_int(f, "support", default_val=30),
        json_int(f, "feedback", default_val=60),
      )
    _ => (30, 30, 30, 60)
  }

  let mstmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(version_no), 0) FROM scorecard_versions WHERE segment = ?",
  )
  bind_str(mstmt, 1, segment)
  let mut max_ver = 0
  if step_row(mstmt) {
    max_ver = col_int(mstmt, 0)
  }
  mstmt.finalize() catch { _ => () }
  let next_ver = max_ver + 1
  let id = next_id("sc")
  let title = json_str(body, "title", default_val="\{segment} 评分卡 v\{next_ver}")
  let now = @plugin_kit.now_iso()

  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO scorecard_versions(id, segment, version_no, title, weight_activity, weight_adoption, weight_support, weight_feedback, green_min, yellow_min, freshness_activity_days, freshness_adoption_days, freshness_support_days, freshness_feedback_days, min_coverage_pct, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)",
  )
  bind_str(ins, 1, id)
  bind_str(ins, 2, segment)
  bind_int(ins, 3, next_ver)
  bind_str(ins, 4, title)
  bind_int(ins, 5, wa)
  bind_int(ins, 6, wd)
  bind_int(ins, 7, ws)
  bind_int(ins, 8, wf)
  bind_int(ins, 9, green_min)
  bind_int(ins, 10, yellow_min)
  bind_int(ins, 11, fa)
  bind_int(ins, 12, fd)
  bind_int(ins, 13, fs)
  bind_int(ins, 14, ff)
  bind_int(ins, 15, min_cov)
  bind_str(ins, 16, now)
  bind_str(ins, 17, now)
  step_and_finalize(ins)

  self.write_audit(actor, "scorecard.create_draft", "scorecard", id, after_version=next_ver, reason=title)
  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(id)
  out["segment"] = Json::string(segment)
  out["version_no"] = Json::number(next_ver.to_double())
  out["status"] = Json::string("draft")
  Json::object(out)
}

///|
pub fn Store::publish_scorecard(
  self : Store,
  scorecard_id : String,
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  if !actor.can_manage() {
    raise @plugin_kit.Forbidden("仅客户成功主管或管理员可发布评分卡版本")
  }
  let chk = prepare_stmt(
    self.conn,
    "SELECT segment, version_no, status FROM scorecard_versions WHERE id = ?",
  )
  bind_str(chk, 1, scorecard_id)
  let mut segment = ""
  let mut ver = 0
  let mut st = ""
  if step_row(chk) {
    segment = col_str(chk, 0)
    ver = col_int(chk, 1)
    st = col_str(chk, 2)
  }
  chk.finalize() catch { _ => () }
  if st == "" {
    raise @plugin_kit.NotFound("未找到评分卡版本")
  }
  if st != "draft" {
    raise @plugin_kit.Conflict("SCORECARD_NOT_DRAFT", "仅草稿评分卡可发布")
  }
  let now = @plugin_kit.now_iso()
  let arch = prepare_stmt(
    self.conn,
    "UPDATE scorecard_versions SET status = 'archived', updated_at = ? WHERE segment = ? AND status = 'published'",
  )
  bind_str(arch, 1, now)
  bind_str(arch, 2, segment)
  step_and_finalize(arch)

  let pub_stmt = prepare_stmt(
    self.conn,
    "UPDATE scorecard_versions SET status = 'published', published_by = ?, published_by_name = ?, published_at = ?, updated_at = ? WHERE id = ?",
  )
  bind_int(pub_stmt, 1, actor.userid)
  bind_str(pub_stmt, 2, actor.nickname)
  bind_str(pub_stmt, 3, now)
  bind_str(pub_stmt, 4, now)
  bind_str(pub_stmt, 5, scorecard_id)
  step_and_finalize(pub_stmt)

  self.write_audit(actor, "scorecard.publish", "scorecard", scorecard_id, after_version=ver, reason="publish \{segment} v\{ver}")
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(scorecard_id)
  m["segment"] = Json::string(segment)
  m["version_no"] = Json::number(ver.to_double())
  m["status"] = Json::string("published")
  Json::object(m)
}

///|
pub fn Store::record_metric_observation(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  if !actor.can_operate_cs() {
    raise @plugin_kit.Forbidden("无权录入健康指标观察值")
  }
  let service_id = json_str(body, "service_id")
  let metric_key = json_str(body, "metric_key")
  let period = json_str(body, "period")
  let source_key = json_str(body, "source_key")
  if service_id == "" || period == "" || source_key == "" {
    raise @plugin_kit.BadRequest("MISSING_METRIC_FIELDS", "service_id、period、source_key 均不能为空")
  }
  if metric_key != "activity" && metric_key != "adoption" && metric_key != "support" && metric_key != "feedback" {
    raise @plugin_kit.BadRequest("INVALID_METRIC_KEY", "指标维度仅支持 activity / adoption / support / feedback")
  }
  let value_scaled = json_double(body, "value_scaled", default_val=-1.0)
  if value_scaled < 0.0 || value_scaled > 100.0 {
    raise @plugin_kit.BadRequest("INVALID_METRIC_VALUE", "指标得分必须在 0 到 100 之间")
  }
  let quality = json_str(body, "quality", default_val="verified")
  let now = @plugin_kit.now_iso()
  let observed_at = json_str(body, "observed_at", default_val=now)
  let note = json_str(body, "note")

  // Lookup customer_id
  let sstmt = prepare_stmt(self.conn, "SELECT customer_id FROM service_instances WHERE id = ?")
  bind_str(sstmt, 1, service_id)
  let mut customer_id = ""
  if step_row(sstmt) {
    customer_id = col_str(sstmt, 0)
  }
  sstmt.finalize() catch { _ => () }
  if customer_id == "" {
    raise @plugin_kit.NotFound("未找到指定服务实例")
  }

  // Append next revision_no for (service_id, source_key)
  let rstmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(revision_no), 0) FROM metric_observations WHERE service_id = ? AND source_key = ?",
  )
  bind_str(rstmt, 1, service_id)
  bind_str(rstmt, 2, source_key)
  let mut max_rev = 0
  if step_row(rstmt) {
    max_rev = col_int(rstmt, 0)
  }
  rstmt.finalize() catch { _ => () }
  let next_rev = max_rev + 1

  let id = next_id("obs")
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO metric_observations(id, service_id, metric_key, period, value_scaled, source_key, quality, revision_no, observed_at, note, recorded_by, recorded_by_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(ins, 1, id)
  bind_str(ins, 2, service_id)
  bind_str(ins, 3, metric_key)
  bind_str(ins, 4, period)
  bind_double(ins, 5, value_scaled)
  bind_str(ins, 6, source_key)
  bind_str(ins, 7, quality)
  bind_int(ins, 8, next_rev)
  bind_str(ins, 9, observed_at)
  bind_str(ins, 10, note)
  bind_int(ins, 11, actor.userid)
  bind_str(ins, 12, actor.nickname)
  bind_str(ins, 13, now)
  step_and_finalize(ins)

  if metric_key == "activity" {
    self.evaluate_low_activity_signal(service_id, customer_id, as_of=observed_at)
  }

  self.write_audit(actor, "metric.record", "metric_observation", id, after_version=next_rev, reason="\{metric_key}=\{value_scaled}")
  let preview = self.compute_health(service_id, as_of=observed_at)
  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(id)
  out["revision_no"] = Json::number(next_rev.to_double())
  out["health_preview"] = preview.to_json()
  Json::object(out)
}

///|
pub fn Store::preview_customer_health(
  self : Store,
  service_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let as_of = json_str(body, "as_of")
  let scorecard_version_id = json_str(body, "scorecard_version_id")
  let commit_snapshot = json_bool(body, "commit_snapshot", default_val=false)
  let calc = self.compute_health(service_id, as_of~, scorecard_version_id~)

  if commit_snapshot {
    if !actor.can_operate_cs() {
      raise @plugin_kit.Forbidden("无权保存健康度快照")
    }
    // Lookup current customer CSM for historical owner snapshot
    let cstmt = prepare_stmt(self.conn, "SELECT csm_id, csm_name FROM customers WHERE id = ?")
    bind_str(cstmt, 1, calc.customer_id)
    let mut owner_id = 0
    let mut owner_name = ""
    if step_row(cstmt) {
      owner_id = col_int(cstmt, 0)
      owner_name = col_str(cstmt, 1)
    }
    cstmt.finalize() catch { _ => () }

    // Ensure historical snapshot is NEVER overwritten! Check uniqueness first.
    let chk = prepare_stmt(
      self.conn,
      "SELECT id FROM health_snapshots WHERE service_id = ? AND as_of = ? AND scorecard_version_id = ?",
    )
    bind_str(chk, 1, calc.service_id)
    bind_str(chk, 2, calc.as_of)
    bind_str(chk, 3, calc.scorecard_version_id)
    let mut dup_id = ""
    if step_row(chk) {
      dup_id = col_str(chk, 0)
    }
    chk.finalize() catch { _ => () }
    if dup_id != "" {
      raise @plugin_kit.Conflict(
        "SNAPSHOT_IMMUTABLE",
        "该时间水位与评分卡版本已存在冻结快照，历史快照不可覆盖",
      )
    }

    let snap_id = next_id("snap")
    let exp_obj : Map[String, Json] = Map([])
    exp_obj["summary"] = Json::string(calc.explanation_summary)
    exp_obj["missing"] = Json::array(calc.missing_metrics.map(fn(s) { Json::string(s) }))
    exp_obj["stale"] = Json::array(calc.stale_metrics.map(fn(s) { Json::string(s) }))
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO health_snapshots(id, service_id, customer_id, as_of, scorecard_version_id, score_scaled, coverage_scaled, estimated, band, explanation_json, owner_snapshot_id, owner_snapshot_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(ins, 1, snap_id)
    bind_str(ins, 2, calc.service_id)
    bind_str(ins, 3, calc.customer_id)
    bind_str(ins, 4, calc.as_of)
    bind_str(ins, 5, calc.scorecard_version_id)
    bind_double(ins, 6, calc.score_scaled)
    bind_double(ins, 7, calc.coverage_scaled)
    bind_bool(ins, 8, calc.estimated)
    bind_str(ins, 9, calc.band)
    bind_str(ins, 10, Json::object(exp_obj).stringify())
    bind_int(ins, 11, owner_id)
    bind_str(ins, 12, owner_name)
    bind_str(ins, 13, @plugin_kit.now_iso())
    step_and_finalize(ins)
    self.write_audit(actor, "health_snapshot.commit", "health_snapshot", snap_id, reason=calc.band)
  }

  calc.to_json()
}

///|
pub fn Store::get_customer_health_history(
  self : Store,
  customer_id : String,
) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT h.id, h.service_id, s.product_name, h.as_of, h.scorecard_version_id, sc.version_no, h.score_scaled, h.coverage_scaled, h.estimated, h.band, h.explanation_json, h.owner_snapshot_id, h.owner_snapshot_name, h.created_at FROM health_snapshots h JOIN service_instances s ON s.id = h.service_id JOIN scorecard_versions sc ON sc.id = h.scorecard_version_id WHERE h.customer_id = ? ORDER BY h.as_of DESC, h.created_at DESC",
  )
  bind_str(stmt, 1, customer_id)
  let items : Array[Json] = []
  try {
    while stmt.step() {
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(stmt, 0))
      m["service_id"] = Json::string(col_str(stmt, 1))
      m["product_name"] = Json::string(col_str(stmt, 2))
      m["as_of"] = Json::string(col_str(stmt, 3))
      m["scorecard_version_id"] = Json::string(col_str(stmt, 4))
      m["scorecard_version_no"] = Json::number(col_int(stmt, 5).to_double())
      m["score_scaled"] = Json::number(col_double(stmt, 6))
      m["coverage_scaled"] = Json::number(col_double(stmt, 7))
      m["estimated"] = Json::boolean(col_bool(stmt, 8))
      m["band"] = Json::string(col_str(stmt, 9))
      let exp_raw = col_str(stmt, 10)
      m["explanation"] = @json.parse(exp_raw) catch { _ => Json::string(exp_raw) }
      m["owner_snapshot_id"] = Json::number(col_int(stmt, 11).to_double())
      m["owner_snapshot_name"] = Json::string(col_str(stmt, 12))
      m["created_at"] = Json::string(col_str(stmt, 13))
      items.push(Json::object(m))
    }
  } catch { _ => () }
  stmt.finalize() catch { _ => () }
  Json::array(items)
}

///|
pub fn Store::list_signals(
  self : Store,
  state~ : String = "",
  customer_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT g.id, g.service_id, g.customer_id, c.name, g.rule_key, g.episode_no, g.state, g.severity, g.title, g.detail, g.acknowledged_by, g.acknowledged_by_name, g.acknowledged_at, g.next_action, g.next_on, g.opened_at, g.resolved_at FROM signals g JOIN customers c ON c.id = g.customer_id ORDER BY CASE g.state WHEN 'open' THEN 0 WHEN 'acknowledged' THEN 1 ELSE 2 END, g.opened_at DESC",
  )
  let items : Array[Json] = []
  try {
    while stmt.step() {
      let sid = col_str(stmt, 0)
      let cid = col_str(stmt, 2)
      let st = col_str(stmt, 6)
      if state != "" && state != "all" && st != state {
        continue
      }
      if customer_id != "" && cid != customer_id {
        continue
      }
      // Attach playbooks triggered by this signal
      let pbstmt = prepare_stmt(
        self.conn,
        "SELECT id, title, reason, owner_id, owner_name, next_contact_on, escalation_path, status, created_at FROM playbooks WHERE trigger_signal_id = ? ORDER BY created_at DESC",
      )
      bind_str(pbstmt, 1, sid)
      let pbs : Array[Json] = []
      while pbstmt.step() {
        let pm : Map[String, Json] = Map([])
        pm["id"] = Json::string(col_str(pbstmt, 0))
        pm["title"] = Json::string(col_str(pbstmt, 1))
        pm["reason"] = Json::string(col_str(pbstmt, 2))
        pm["owner_id"] = Json::number(col_int(pbstmt, 3).to_double())
        pm["owner_name"] = Json::string(col_str(pbstmt, 4))
        pm["next_contact_on"] = Json::string(col_str(pbstmt, 5))
        pm["escalation_path"] = Json::string(col_str(pbstmt, 6))
        pm["status"] = Json::string(col_str(pbstmt, 7))
        pm["created_at"] = Json::string(col_str(pbstmt, 8))
        pbs.push(Json::object(pm))
      }
      pbstmt.finalize() catch { _ => () }

      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(sid)
      m["service_id"] = Json::string(col_str(stmt, 1))
      m["customer_id"] = Json::string(cid)
      m["customer_name"] = Json::string(col_str(stmt, 3))
      m["rule_key"] = Json::string(col_str(stmt, 4))
      m["episode_no"] = Json::number(col_int(stmt, 5).to_double())
      m["state"] = Json::string(st)
      m["is_active_risk"] = Json::boolean(st != "resolved")
      m["severity"] = Json::string(col_str(stmt, 7))
      m["title"] = Json::string(col_str(stmt, 8))
      m["detail"] = Json::string(col_str(stmt, 9))
      m["acknowledged_by"] = Json::number(col_int(stmt, 10).to_double())
      m["acknowledged_by_name"] = Json::string(col_str(stmt, 11))
      m["acknowledged_at"] = Json::string(col_str(stmt, 12))
      m["next_action"] = Json::string(col_str(stmt, 13))
      m["next_on"] = Json::string(col_str(stmt, 14))
      m["opened_at"] = Json::string(col_str(stmt, 15))
      m["resolved_at"] = Json::string(col_str(stmt, 16))
      m["playbooks"] = Json::array(pbs)
      items.push(Json::object(m))
    }
  } catch { _ => () }
  stmt.finalize() catch { _ => () }
  Json::array(items)
}

///|
pub fn Store::acknowledge_signal(
  self : Store,
  signal_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  if !actor.can_operate_cs() {
    raise @plugin_kit.Forbidden("无权认领健康风险信号")
  }
  let next_action = json_str(body, "next_action")
  if next_action == "" {
    raise @plugin_kit.BadRequest("MISSING_NEXT_ACTION", "认领信号必须填写下一步行动")
  }
  let next_on = json_str(body, "next_on")
  let chk = prepare_stmt(self.conn, "SELECT state FROM signals WHERE id = ?")
  bind_str(chk, 1, signal_id)
  let mut st = ""
  if step_row(chk) {
    st = col_str(chk, 0)
  }
  chk.finalize() catch { _ => () }
  if st == "" {
    raise @plugin_kit.NotFound("未找到健康信号")
  }
  if st == "resolved" {
    raise @plugin_kit.Conflict("SIGNAL_ALREADY_RESOLVED", "已恢复关闭的信号不可再次认领")
  }
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE signals SET state = 'acknowledged', acknowledged_by = ?, acknowledged_by_name = ?, acknowledged_at = ?, next_action = ?, next_on = ?, updated_at = ? WHERE id = ?",
  )
  bind_int(upd, 1, actor.userid)
  bind_str(upd, 2, actor.nickname)
  bind_str(upd, 3, now)
  bind_str(upd, 4, next_action)
  bind_str(upd, 5, next_on)
  bind_str(upd, 6, now)
  bind_str(upd, 7, signal_id)
  step_and_finalize(upd)

  self.write_audit(actor, "signal.acknowledge", "signal", signal_id, reason=next_action)
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(signal_id)
  m["state"] = Json::string("acknowledged")
  m["is_active_risk"] = Json::boolean(true)
  m["acknowledged_by_name"] = Json::string(actor.nickname)
  m["next_action"] = Json::string(next_action)
  Json::object(m)
}

///|
pub fn Store::start_recovery_playbook(
  self : Store,
  signal_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  if !actor.can_operate_cs() {
    raise @plugin_kit.Forbidden("无权启动风险挽回计划")
  }
  let title = json_str(body, "title")
  let reason = json_str(body, "reason")
  let next_contact_on = json_str(body, "next_contact_on")
  if title == "" || reason == "" || next_contact_on == "" {
    raise @plugin_kit.BadRequest("MISSING_PLAYBOOK_FIELDS", "挽回计划标题、风险原因及下次联系日期均为必填")
  }
  let chk = prepare_stmt(self.conn, "SELECT customer_id FROM signals WHERE id = ?")
  bind_str(chk, 1, signal_id)
  let mut cid = ""
  if step_row(chk) {
    cid = col_str(chk, 0)
  }
  chk.finalize() catch { _ => () }
  if cid == "" {
    raise @plugin_kit.NotFound("未找到触发信号")
  }
  let id = next_id("pb")
  let now = @plugin_kit.now_iso()
  let owner_id = json_int(body, "owner_id", default_val=actor.userid)
  let owner_name = json_str(body, "owner_name", default_val=actor.nickname)
  let escalation_path = json_str(body, "escalation_path")
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO playbooks(id, customer_id, trigger_signal_id, title, reason, owner_id, owner_name, next_contact_on, escalation_path, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)",
  )
  bind_str(ins, 1, id)
  bind_str(ins, 2, cid)
  bind_str(ins, 3, signal_id)
  bind_str(ins, 4, title)
  bind_str(ins, 5, reason)
  bind_int(ins, 6, owner_id)
  bind_str(ins, 7, owner_name)
  bind_str(ins, 8, next_contact_on)
  bind_str(ins, 9, escalation_path)
  bind_str(ins, 10, now)
  bind_str(ins, 11, now)
  step_and_finalize(ins)
  self.write_audit(actor, "playbook.start", "playbook", id, reason=title)

  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(id)
  m["customer_id"] = Json::string(cid)
  m["trigger_signal_id"] = Json::string(signal_id)
  m["title"] = Json::string(title)
  m["status"] = Json::string("active")
  Json::object(m)
}

///|
/// Transition overdue unconfirmed renewal cycles to pending_confirmation (NEVER auto-churn).
pub fn Store::sync_overdue_renewals(
  self : Store,
  as_of_date~ : String = "",
) -> Int32 raise @plugin_kit.ApiFail {
  let today = if as_of_date == "" {
    @plugin_kit.format_date_utc(@plugin_kit.now_ms())
  } else {
    as_of_date
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id FROM renewal_cycles WHERE due_on <= ? AND status IN ('upcoming', 'engaging')",
  )
  bind_str(stmt, 1, today)
  let ids : Array[String] = []
  try {
    while stmt.step() {
      ids.push(col_str(stmt, 0))
    }
  } catch { _ => () }
  stmt.finalize() catch { _ => () }
  let now = @plugin_kit.now_iso()
  for id in ids {
    let upd = prepare_stmt(
      self.conn,
      "UPDATE renewal_cycles SET status = 'pending_confirmation', updated_at = ? WHERE id = ?",
    )
    bind_str(upd, 1, now)
    bind_str(upd, 2, id)
    step_and_finalize(upd)
  }
  ids.length()
}

///|
pub fn Store::list_renewals(
  self : Store,
  actor : AuthUser,
  status~ : String = "",
  customer_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let can_sensitive = actor.can_read_sensitive()
  let stmt = prepare_stmt(
    self.conn,
    "SELECT r.id, r.service_id, r.customer_id, c.name, s.product_name, s.currency, s.reference_amount_minor, r.cycle_key, r.due_on, r.owner_id, r.owner_name, r.status, r.intent, r.blocker, r.external_contract_ref, r.confirmation_mode, r.confirmed_by_name, r.secondary_confirmer_name, r.revisit_on, r.outcome_reason, r.next_cycle_id, r.row_version, r.updated_at FROM renewal_cycles r JOIN customers c ON c.id = r.customer_id JOIN service_instances s ON s.id = r.service_id ORDER BY r.due_on ASC",
  )
  let items : Array[Json] = []
  try {
    while stmt.step() {
      let rid = col_str(stmt, 0)
      let cid = col_str(stmt, 2)
      let st = col_str(stmt, 11)
      if status != "" && status != "all" && st != status {
        continue
      }
      if customer_id != "" && cid != customer_id {
        continue
      }
      let evstmt = prepare_stmt(
        self.conn,
        "SELECT id, kind, occurred_at, intent, blocker, reason, source_ref, next_on, actor_name FROM renewal_events WHERE cycle_id = ? ORDER BY occurred_at DESC LIMIT 10",
      )
      bind_str(evstmt, 1, rid)
      let events : Array[Json] = []
      while evstmt.step() {
        let em : Map[String, Json] = Map([])
        em["id"] = Json::string(col_str(evstmt, 0))
        em["kind"] = Json::string(col_str(evstmt, 1))
        em["occurred_at"] = Json::string(col_str(evstmt, 2))
        em["intent"] = Json::string(col_str(evstmt, 3))
        em["blocker"] = Json::string(col_str(evstmt, 4))
        em["reason"] = Json::string(col_str(evstmt, 5))
        em["source_ref"] = Json::string(col_str(evstmt, 6))
        em["next_on"] = Json::string(col_str(evstmt, 7))
        em["actor_name"] = Json::string(col_str(evstmt, 8))
        events.push(Json::object(em))
      }
      evstmt.finalize() catch { _ => () }

      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(rid)
      m["service_id"] = Json::string(col_str(stmt, 1))
      m["customer_id"] = Json::string(cid)
      m["customer_name"] = Json::string(col_str(stmt, 3))
      m["product_name"] = Json::string(col_str(stmt, 4))
      m["currency"] = Json::string(col_str(stmt, 5))
      if can_sensitive {
        m["reference_amount_minor"] = Json::number(col_int64(stmt, 6).to_double())
        m["reference_amount_masked"] = Json::boolean(false)
      } else {
        m["reference_amount_minor"] = Json::null()
        m["reference_amount_masked"] = Json::boolean(true)
      }
      m["cycle_key"] = Json::string(col_str(stmt, 7))
      m["due_on"] = Json::string(col_str(stmt, 8))
      m["owner_id"] = Json::number(col_int(stmt, 9).to_double())
      m["owner_name"] = Json::string(col_str(stmt, 10))
      m["status"] = Json::string(st)
      m["intent"] = Json::string(col_str(stmt, 12))
      m["blocker"] = Json::string(col_str(stmt, 13))
      m["external_contract_ref"] = Json::string(col_str(stmt, 14))
      m["confirmation_mode"] = Json::string(col_str(stmt, 15))
      m["confirmed_by_name"] = Json::string(col_str(stmt, 16))
      m["secondary_confirmer_name"] = Json::string(col_str(stmt, 17))
      m["revisit_on"] = Json::string(col_str(stmt, 18))
      m["outcome_reason"] = Json::string(col_str(stmt, 19))
      m["next_cycle_id"] = Json::string(col_str(stmt, 20))
      m["version"] = Json::number(col_int(stmt, 21).to_double())
      m["updated_at"] = Json::string(col_str(stmt, 22))
      m["events"] = Json::array(events)
      items.push(Json::object(m))
    }
  } catch { _ => () }
  stmt.finalize() catch { _ => () }
  Json::array(items)
}

///|
pub fn Store::create_renewal_cycle(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
  idempotency_key~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !actor.can_operate_cs() {
    raise @plugin_kit.Forbidden("无权创建续约周期")
  }
  let digest = payload_digest(body)
  match self.check_idempotency(idempotency_key, "create_renewal", digest) {
    Some(prev) => return prev
    None => ()
  }
  let service_id = json_str(body, "service_id")
  let cycle_key = json_str(body, "cycle_key")
  let due_on = json_str(body, "due_on")
  if service_id == "" || cycle_key == "" || due_on == "" {
    raise @plugin_kit.BadRequest("MISSING_RENEWAL_FIELDS", "service_id、cycle_key 与 due_on 为必填项")
  }
  let sstmt = prepare_stmt(self.conn, "SELECT customer_id FROM service_instances WHERE id = ?")
  bind_str(sstmt, 1, service_id)
  let mut cid = ""
  if step_row(sstmt) {
    cid = col_str(sstmt, 0)
  }
  sstmt.finalize() catch { _ => () }
  if cid == "" {
    raise @plugin_kit.NotFound("未找到服务实例")
  }
  let dup = prepare_stmt(
    self.conn,
    "SELECT id FROM renewal_cycles WHERE service_id = ? AND cycle_key = ?",
  )
  bind_str(dup, 1, service_id)
  bind_str(dup, 2, cycle_key)
  let mut exists = false
  if step_row(dup) {
    exists = true
  }
  dup.finalize() catch { _ => () }
  if exists {
    raise @plugin_kit.Conflict("DUPLICATE_RENEWAL_CYCLE", "该服务实例已存在相同续约周期 \{cycle_key}")
  }

  let id = next_id("ren")
  let now = @plugin_kit.now_iso()
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO renewal_cycles(id, service_id, customer_id, cycle_key, due_on, owner_id, owner_name, status, intent, row_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'upcoming', 'unknown', 1, ?, ?)",
  )
  bind_str(ins, 1, id)
  bind_str(ins, 2, service_id)
  bind_str(ins, 3, cid)
  bind_str(ins, 4, cycle_key)
  bind_str(ins, 5, due_on)
  bind_int(ins, 6, json_int(body, "owner_id", default_val=actor.userid))
  bind_str(ins, 7, json_str(body, "owner_name", default_val=actor.nickname))
  bind_str(ins, 8, now)
  bind_str(ins, 9, now)
  step_and_finalize(ins)
  self.write_audit(actor, "renewal.create", "renewal_cycle", id, after_version=1, reason=cycle_key)

  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(id)
  m["service_id"] = Json::string(service_id)
  m["customer_id"] = Json::string(cid)
  m["cycle_key"] = Json::string(cycle_key)
  m["due_on"] = Json::string(due_on)
  m["status"] = Json::string("upcoming")
  let resp = Json::object(m)
  self.save_idempotency(idempotency_key, "create_renewal", digest, resp)
  resp
}

///|
pub fn Store::record_renewal_followup(
  self : Store,
  cycle_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  if !actor.can_operate_cs() {
    raise @plugin_kit.Forbidden("无权记录续约跟进")
  }
  let intent = json_str(body, "intent", default_val="neutral")
  let blocker = json_str(body, "blocker")
  let summary = json_str(body, "summary")
  let next_on = json_str(body, "next_on")
  if summary == "" {
    raise @plugin_kit.BadRequest("MISSING_SUMMARY", "续约跟进摘要不能为空")
  }
  let chk = prepare_stmt(self.conn, "SELECT status FROM renewal_cycles WHERE id = ?")
  bind_str(chk, 1, cycle_id)
  let mut st = ""
  if step_row(chk) {
    st = col_str(chk, 0)
  }
  chk.finalize() catch { _ => () }
  if st == "" {
    raise @plugin_kit.NotFound("未找到续约周期")
  }
  let now = @plugin_kit.now_iso()
  let ev_id = next_id("rev")
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO renewal_events(id, cycle_id, kind, occurred_at, intent, blocker, reason, next_on, actor_id, actor_name, created_at) VALUES (?, ?, 'followup', ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(ins, 1, ev_id)
  bind_str(ins, 2, cycle_id)
  bind_str(ins, 3, now)
  bind_str(ins, 4, intent)
  bind_str(ins, 5, blocker)
  bind_str(ins, 6, summary)
  bind_str(ins, 7, next_on)
  bind_int(ins, 8, actor.userid)
  bind_str(ins, 9, actor.nickname)
  bind_str(ins, 10, now)
  step_and_finalize(ins)

  // Move upcoming -> engaging; NEVER change status to renewed merely because intent == positive!
  let next_st = if st == "upcoming" { "engaging" } else { st }
  let upd = prepare_stmt(
    self.conn,
    "UPDATE renewal_cycles SET status = ?, intent = ?, blocker = ?, updated_at = ? WHERE id = ?",
  )
  bind_str(upd, 1, next_st)
  bind_str(upd, 2, intent)
  bind_str(upd, 3, blocker)
  bind_str(upd, 4, now)
  bind_str(upd, 5, cycle_id)
  step_and_finalize(upd)

  self.write_audit(actor, "renewal.followup", "renewal_cycle", cycle_id, reason="intent=\{intent}")
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(ev_id)
  m["cycle_id"] = Json::string(cycle_id)
  m["status"] = Json::string(next_st)
  m["intent"] = Json::string(intent)
  Json::object(m)
}

///|
/// Confirm renewal outcome:
/// - Unauthorized / AI callers rejected with 403.
/// - `renewed` requires either formal_source + non-empty source_ref OR dual_person + secondary_confirmer_id != actor.userid.
/// - Confirmed `renewed` generates EXACTLY ONE next renewal cycle.
/// - `deferred` requires explicit non-empty `revisit_on`.
pub fn Store::confirm_renewal_outcome(
  self : Store,
  cycle_id : String,
  body : Map[String, Json],
  actor : AuthUser,
  idempotency_key~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !actor.can_confirm_renewal() {
    raise @plugin_kit.Forbidden("当前账号无权确认续约结论")
  }
  let digest = payload_digest(body)
  match self.check_idempotency(idempotency_key, "renewal_outcome:\{cycle_id}", digest) {
    Some(prev) => return prev
    None => ()
  }
  let outcome = json_str(body, "outcome")
  if outcome != "renewed" && outcome != "churned" && outcome != "deferred" {
    raise @plugin_kit.BadRequest("INVALID_OUTCOME", "续约结果仅支持 renewed / churned / deferred")
  }

  let chk = prepare_stmt(
    self.conn,
    "SELECT service_id, customer_id, cycle_key, due_on, owner_id, owner_name, status, next_cycle_id, row_version FROM renewal_cycles WHERE id = ?",
  )
  bind_str(chk, 1, cycle_id)
  let mut service_id = ""
  let mut customer_id = ""
  let mut cycle_key = ""
  let mut due_on = ""
  let mut owner_id = 0
  let mut owner_name = ""
  let mut st = ""
  let mut existing_next_id = ""
  let mut rv = 0
  if step_row(chk) {
    service_id = col_str(chk, 0)
    customer_id = col_str(chk, 1)
    cycle_key = col_str(chk, 2)
    due_on = col_str(chk, 3)
    owner_id = col_int(chk, 4)
    owner_name = col_str(chk, 5)
    st = col_str(chk, 6)
    existing_next_id = col_str(chk, 7)
    rv = col_int(chk, 8)
  }
  chk.finalize() catch { _ => () }
  if st == "" {
    raise @plugin_kit.NotFound("未找到续约周期")
  }
  if st == "renewed" || st == "churned" {
    raise @plugin_kit.Conflict("RENEWAL_ALREADY_FINALIZED", "该续约周期已定性为 \{st}，如需纠错请追加纠正事件而非重复确认")
  }

  let source_ref = json_str(body, "source_ref")
  let mode = json_str(body, "confirmation_mode", default_val="formal_source")
  let sec_id = json_int(body, "secondary_confirmer_id", default_val=0)
  let sec_name = json_str(body, "secondary_confirmer_name")
  let revisit_on = json_str(body, "revisit_on")
  let reason = json_str(body, "reason")

  if outcome == "renewed" {
    if mode == "formal_source" {
      if source_ref == "" {
        raise @plugin_kit.BadRequest(
          "RENEWAL_SOURCE_REQUIRED",
          "确认续约成功必须提供正式续签来源引用（source_ref）或选择双人独立确认",
        )
      }
    } else if mode == "dual_person" {
      if sec_id <= 0 || sec_id == actor.userid || sec_name == "" {
        raise @plugin_kit.BadRequest(
          "DUAL_CONFIRMATION_REQUIRED",
          "双人手工确认必须指定另一位独立复核人（不可与当前确认人相同）",
        )
      }
    } else {
      raise @plugin_kit.BadRequest("INVALID_CONFIRMATION_MODE", "确认方式仅支持 formal_source 或 dual_person")
    }
  } else if outcome == "deferred" {
    if revisit_on == "" {
      raise @plugin_kit.BadRequest("REVISIT_DATE_REQUIRED", "续约待定（deferred）必须填写明确的复访日期（revisit_on）")
    }
  }

  let now = @plugin_kit.now_iso()
  let mut generated_next_id = existing_next_id

  if outcome == "renewed" && generated_next_id == "" {
    let next_due = json_str(body, "next_cycle_due_on", default_val=add_years_to_date(due_on, 1))
    let next_key = "\{next_due[:4]}-NEXT-\{cycle_key}"
    let nid = next_id("ren")
    let nins = prepare_stmt(
      self.conn,
      "INSERT INTO renewal_cycles(id, service_id, customer_id, cycle_key, due_on, owner_id, owner_name, status, intent, row_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'upcoming', 'unknown', 1, ?, ?)",
    )
    bind_str(nins, 1, nid)
    bind_str(nins, 2, service_id)
    bind_str(nins, 3, customer_id)
    bind_str(nins, 4, next_key)
    bind_str(nins, 5, next_due)
    bind_int(nins, 6, owner_id)
    bind_str(nins, 7, owner_name)
    bind_str(nins, 8, now)
    bind_str(nins, 9, now)
    step_and_finalize(nins)
    generated_next_id = nid

    // Extend service instance end_on to reflect confirmed renewal period
    let usvc = prepare_stmt(
      self.conn,
      "UPDATE service_instances SET end_on = ?, updated_at = ? WHERE id = ?",
    )
    bind_str(usvc, 1, next_due)
    bind_str(usvc, 2, now)
    bind_str(usvc, 3, service_id)
    step_and_finalize(usvc)
  }

  let upd = prepare_stmt(
    self.conn,
    "UPDATE renewal_cycles SET status = ?, external_contract_ref = ?, confirmation_mode = ?, confirmed_by = ?, confirmed_by_name = ?, secondary_confirmer_id = ?, secondary_confirmer_name = ?, revisit_on = ?, outcome_reason = ?, next_cycle_id = ?, row_version = row_version + 1, updated_at = ? WHERE id = ?",
  )
  bind_str(upd, 1, outcome)
  bind_str(upd, 2, source_ref)
  bind_str(upd, 3, mode)
  bind_int(upd, 4, actor.userid)
  bind_str(upd, 5, actor.nickname)
  bind_int(upd, 6, sec_id)
  bind_str(upd, 7, sec_name)
  bind_str(upd, 8, revisit_on)
  bind_str(upd, 9, reason)
  bind_str(upd, 10, generated_next_id)
  bind_str(upd, 11, now)
  bind_str(upd, 12, cycle_id)
  step_and_finalize(upd)

  let ev_ins = prepare_stmt(
    self.conn,
    "INSERT INTO renewal_events(id, cycle_id, kind, occurred_at, reason, source_ref, next_on, actor_id, actor_name, created_at) VALUES (?, ?, 'outcome', ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(ev_ins, 1, next_id("rev"))
  bind_str(ev_ins, 2, cycle_id)
  bind_str(ev_ins, 3, now)
  bind_str(ev_ins, 4, "\{outcome}: \{reason}")
  bind_str(ev_ins, 5, source_ref)
  bind_str(ev_ins, 6, revisit_on)
  bind_int(ev_ins, 7, actor.userid)
  bind_str(ev_ins, 8, actor.nickname)
  bind_str(ev_ins, 9, now)
  step_and_finalize(ev_ins)

  self.write_audit(
    actor,
    "renewal.confirm_outcome",
    "renewal_cycle",
    cycle_id,
    before_version=rv,
    after_version=rv + 1,
    reason="\{outcome} (\{mode})",
  )
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(cycle_id)
  m["status"] = Json::string(outcome)
  m["confirmation_mode"] = Json::string(mode)
  m["external_contract_ref"] = Json::string(source_ref)
  m["next_cycle_id"] = Json::string(generated_next_id)
  m["revisit_on"] = Json::string(revisit_on)
  let resp = Json::object(m)
  self.save_idempotency(idempotency_key, "renewal_outcome:\{cycle_id}", digest, resp)
  resp
}

///|
/// Portfolio metrics strictly separated by currency and explicit denominators.
/// Never counts `unknown` accounts in `green`, and never counts `positive` intent as `renewed`.
pub fn Store::get_portfolio_metrics(
  self : Store,
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let can_sensitive = actor.can_read_sensitive()
  // Health band counts across active (non-merged) customers
  let cstmt = prepare_stmt(
    self.conn,
    "SELECT id FROM customers WHERE status != 'merged'",
  )
  let mut green = 0
  let mut yellow = 0
  let mut red = 0
  let mut unknown = 0
  let mut total_customers = 0
  try {
    while cstmt.step() {
      total_customers = total_customers + 1
      let cid = col_str(cstmt, 0)
      let (_, _, _, band, _) = self.latest_customer_snapshot(cid)
      if band == "green" {
        green = green + 1
      } else if band == "yellow" {
        yellow = yellow + 1
      } else if band == "red" {
        red = red + 1
      } else {
        unknown = unknown + 1
      }
    }
  } catch { _ => () }
  cstmt.finalize() catch { _ => () }

  let open_signals = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM signals WHERE state IN ('open', 'acknowledged')",
  )
  let delayed_milestones = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM milestones WHERE status != 'verified' AND extension_count > 0",
  )
  let pending_renewals = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM renewal_cycles WHERE status IN ('upcoming', 'engaging', 'pending_confirmation', 'deferred')",
  )

  // Currency-partitioned rollups
  let rstmt = prepare_stmt(
    self.conn,
    "SELECT s.currency, r.status, s.reference_amount_minor FROM renewal_cycles r JOIN service_instances s ON s.id = r.service_id",
  )
  let cur_total_cycles : Map[String, Int32] = Map([])
  let cur_renewed_cycles : Map[String, Int32] = Map([])
  let cur_churned_cycles : Map[String, Int32] = Map([])
  let cur_pending_cycles : Map[String, Int32] = Map([])
  let cur_total_minor : Map[String, Int64] = Map([])
  let cur_renewed_minor : Map[String, Int64] = Map([])

  try {
    while rstmt.step() {
      let cur = col_str(rstmt, 0)
      let st = col_str(rstmt, 1)
      let amt = col_int64(rstmt, 2)
      cur_total_cycles[cur] = cur_total_cycles.get(cur).unwrap_or(0) + 1
      cur_total_minor[cur] = cur_total_minor.get(cur).unwrap_or(0L) + amt
      if st == "renewed" {
        cur_renewed_cycles[cur] = cur_renewed_cycles.get(cur).unwrap_or(0) + 1
        cur_renewed_minor[cur] = cur_renewed_minor.get(cur).unwrap_or(0L) + amt
      } else if st == "churned" {
        cur_churned_cycles[cur] = cur_churned_cycles.get(cur).unwrap_or(0) + 1
      } else {
        cur_pending_cycles[cur] = cur_pending_cycles.get(cur).unwrap_or(0) + 1
      }
    }
  } catch { _ => () }
  rstmt.finalize() catch { _ => () }

  let currencies : Array[Json] = []
  cur_total_cycles.each(fn(cur, tot) {
    let ren = cur_renewed_cycles.get(cur).unwrap_or(0)
    let chn = cur_churned_cycles.get(cur).unwrap_or(0)
    let pend = cur_pending_cycles.get(cur).unwrap_or(0)
    let finalized = ren + chn
    let cycle_rate = if finalized > 0 {
      round2(ren.to_double() * 100.0 / finalized.to_double())
    } else {
      0.0
    }
    let tot_m = cur_total_minor.get(cur).unwrap_or(0L)
    let ren_m = cur_renewed_minor.get(cur).unwrap_or(0L)
    let cm : Map[String, Json] = Map([])
    cm["currency"] = Json::string(cur)
    cm["total_cycles"] = Json::number(tot.to_double())
    cm["renewed_cycles"] = Json::number(ren.to_double())
    cm["churned_cycles"] = Json::number(chn.to_double())
    cm["pending_cycles"] = Json::number(pend.to_double())
    cm["renewal_rate_by_finalized_cycles_pct"] = Json::number(cycle_rate)
    if can_sensitive {
      cm["total_reference_amount_minor"] = Json::number(tot_m.to_double())
      cm["verified_renewed_amount_minor"] = Json::number(ren_m.to_double())
      cm["masked"] = Json::boolean(false)
    } else {
      cm["total_reference_amount_minor"] = Json::null()
      cm["verified_renewed_amount_minor"] = Json::null()
      cm["masked"] = Json::boolean(true)
    }
    currencies.push(Json::object(cm))
  })

  let dist : Map[String, Json] = Map([])
  dist["green"] = Json::number(green.to_double())
  dist["yellow"] = Json::number(yellow.to_double())
  dist["red"] = Json::number(red.to_double())
  dist["unknown"] = Json::number(unknown.to_double())

  let out : Map[String, Json] = Map([])
  out["total_customers"] = Json::number(total_customers.to_double())
  out["health_distribution"] = Json::object(dist)
  out["active_risk_signals"] = Json::number(open_signals.to_double())
  out["extended_milestones"] = Json::number(delayed_milestones.to_double())
  out["pending_renewals"] = Json::number(pending_renewals.to_double())
  out["by_currency"] = Json::array(currencies)
  out["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(out)
}

///|
pub fn Store::preview_import(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let kind = json_str(body, "kind", default_val="customers")
  let csv_text = json_str(body, "csv_text")
  if kind != "customers" && kind != "metrics" {
    raise @plugin_kit.BadRequest("INVALID_IMPORT_KIND", "导入类型仅支持 customers 或 metrics")
  }
  if csv_text == "" {
    raise @plugin_kit.BadRequest("EMPTY_CSV", "CSV 内容不能为空")
  }
  let rows = parse_csv_rows(csv_text)
  if rows.length() < 2 {
    raise @plugin_kit.BadRequest("CSV_NO_DATA", "CSV 至少需要包含表头与一行数据")
  }
  let valid_payloads : Array[Json] = []
  let errors : Array[Json] = []
  let total_rows = rows.length() - 1

  for i = 1; i < rows.length(); i = i + 1 {
    let r = rows[i]
    let row_no = i + 1
    if kind == "customers" {
      // Expected: external_key,name,segment,product_key,start_on,end_on,currency,reference_amount_minor
      if r.length() < 6 || r[0] == "" || r[1] == "" {
        let em : Map[String, Json] = Map([])
        em["row"] = Json::number(row_no.to_double())
        em["message"] = Json::string("缺少必填列（external_key / name / start_on / end_on）")
        errors.push(Json::object(em))
        continue
      }
      let seg = if r[2] == "" { "growth" } else { r[2] }
      if seg != "enterprise" && seg != "growth" && seg != "smb" {
        let em : Map[String, Json] = Map([])
        em["row"] = Json::number(row_no.to_double())
        em["message"] = Json::string("非法分层值：\{seg}")
        errors.push(Json::object(em))
        continue
      }
      let pm : Map[String, Json] = Map([])
      pm["external_key"] = Json::string(r[0])
      pm["name"] = Json::string(r[1])
      pm["segment"] = Json::string(seg)
      pm["product_key"] = Json::string(if r[3] == "" { "core-suite" } else { r[3] })
      pm["start_on"] = Json::string(r[4])
      pm["end_on"] = Json::string(r[5])
      pm["currency"] = Json::string(if r.length() > 6 && r[6] != "" { r[6] } else { "CNY" })
      let amt = if r.length() > 7 { @string.parse_int64(r[7]) catch { _ => 0L } } else { 0L }
      pm["reference_amount_minor"] = Json::number(amt.to_double())
      valid_payloads.push(Json::object(pm))
    } else {
      // metrics: service_id,metric_key,period,value_scaled,source_key
      if r.length() < 5 || r[0] == "" || r[4] == "" {
        let em : Map[String, Json] = Map([])
        em["row"] = Json::number(row_no.to_double())
        em["message"] = Json::string("缺少必填列（service_id / metric_key / period / value_scaled / source_key）")
        errors.push(Json::object(em))
        continue
      }
      let val = @string.parse_double(r[3]) catch { _ => -1.0 }
      if val < 0.0 || val > 100.0 {
        let em : Map[String, Json] = Map([])
        em["row"] = Json::number(row_no.to_double())
        em["message"] = Json::string("指标分值必须在 0-100 之间")
        errors.push(Json::object(em))
        continue
      }
      let pm : Map[String, Json] = Map([])
      pm["service_id"] = Json::string(r[0])
      pm["metric_key"] = Json::string(r[1])
      pm["period"] = Json::string(r[2])
      pm["value_scaled"] = Json::number(val)
      pm["source_key"] = Json::string(r[4])
      valid_payloads.push(Json::object(pm))
    }
  }

  let run_id = next_id("imp")
  let now = @plugin_kit.now_iso()
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO import_runs(id, kind, status, total_rows, valid_rows, error_rows, payload_json, errors_json, actor_id, actor_name, created_at) VALUES (?, ?, 'previewed', ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(ins, 1, run_id)
  bind_str(ins, 2, kind)
  bind_int(ins, 3, total_rows)
  bind_int(ins, 4, valid_payloads.length())
  bind_int(ins, 5, errors.length())
  bind_str(ins, 6, Json::array(valid_payloads).stringify())
  bind_str(ins, 7, Json::array(errors).stringify())
  bind_int(ins, 8, actor.userid)
  bind_str(ins, 9, actor.nickname)
  bind_str(ins, 10, now)
  step_and_finalize(ins)

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(run_id)
  out["kind"] = Json::string(kind)
  out["status"] = Json::string("previewed")
  out["total_rows"] = Json::number(total_rows.to_double())
  out["valid_rows"] = Json::number(valid_payloads.length().to_double())
  out["error_rows"] = Json::number(errors.length().to_double())
  out["errors"] = Json::array(errors)
  out["preview_items"] = Json::array(valid_payloads)
  Json::object(out)
}

///|
pub fn Store::commit_import(
  self : Store,
  run_id : String,
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  if !actor.can_operate_cs() {
    raise @plugin_kit.Forbidden("无权提交 CSV 导入批次")
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT kind, status, payload_json, error_rows FROM import_runs WHERE id = ?",
  )
  bind_str(stmt, 1, run_id)
  let mut kind = ""
  let mut st = ""
  let mut payload_raw = ""
  let mut err_rows = 0
  if step_row(stmt) {
    kind = col_str(stmt, 0)
    st = col_str(stmt, 1)
    payload_raw = col_str(stmt, 2)
    err_rows = col_int(stmt, 3)
  }
  stmt.finalize() catch { _ => () }
  if kind == "" {
    raise @plugin_kit.NotFound("未找到导入批次")
  }
  if st == "committed" {
    return self.get_import(run_id)
  }
  if err_rows > 0 {
    raise @plugin_kit.BadRequest("IMPORT_HAS_ERRORS", "导入预览仍包含 \{err_rows} 条错误行，请修正后重新预检再提交")
  }
  let parsed = @json.parse(payload_raw) catch { _ => Json::array([]) }
  let mut committed_cnt = 0
  let mut skipped_cnt = 0
  match parsed {
    Array(items) =>
      for item in items {
        match item {
          Object(m) =>
            if kind == "customers" {
              let _ = self.create_customer_draft(m, actor) catch {
                _ => {
                  skipped_cnt = skipped_cnt + 1
                  continue
                }
              }
              committed_cnt = committed_cnt + 1
            } else {
              let _ = self.record_metric_observation(m, actor) catch {
                _ => {
                  skipped_cnt = skipped_cnt + 1
                  continue
                }
              }
              committed_cnt = committed_cnt + 1
            }
          _ => ()
        }
      }
    _ => ()
  }
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE import_runs SET status = 'committed', committed_at = ? WHERE id = ?",
  )
  bind_str(upd, 1, now)
  bind_str(upd, 2, run_id)
  step_and_finalize(upd)
  self.write_audit(actor, "import.commit", "import_run", run_id, reason="committed=\{committed_cnt}, skipped=\{skipped_cnt}")
  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(run_id)
  out["status"] = Json::string("committed")
  out["committed_rows"] = Json::number(committed_cnt.to_double())
  out["skipped_rows"] = Json::number(skipped_cnt.to_double())
  Json::object(out)
}

///|
pub fn Store::get_import(self : Store, run_id : String) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, kind, status, total_rows, valid_rows, error_rows, errors_json, actor_name, created_at, committed_at FROM import_runs WHERE id = ?",
  )
  bind_str(stmt, 1, run_id)
  let m : Map[String, Json] = Map([])
  let mut found = false
  if step_row(stmt) {
    found = true
    m["id"] = Json::string(col_str(stmt, 0))
    m["kind"] = Json::string(col_str(stmt, 1))
    m["status"] = Json::string(col_str(stmt, 2))
    m["total_rows"] = Json::number(col_int(stmt, 3).to_double())
    m["valid_rows"] = Json::number(col_int(stmt, 4).to_double())
    m["error_rows"] = Json::number(col_int(stmt, 5).to_double())
    let er = col_str(stmt, 6)
    m["errors"] = @json.parse(er) catch { _ => Json::array([]) }
    m["actor_name"] = Json::string(col_str(stmt, 7))
    m["created_at"] = Json::string(col_str(stmt, 8))
    m["committed_at"] = Json::string(col_str(stmt, 9))
  }
  stmt.finalize() catch { _ => () }
  if !found {
    raise @plugin_kit.NotFound("未找到导入批次")
  }
  Json::object(m)
}

///|
pub fn Store::list_audit_events(
  self : Store,
  actor : AuthUser,
  entity_type~ : String = "",
  limit~ : Int32 = 50,
) -> Json raise @plugin_kit.ApiFail {
  if !actor.can_manage() {
    raise @plugin_kit.Forbidden("仅管理员或客户成功主管可查看审计日志")
  }
  let safe_limit = if limit <= 0 || limit > 100 { 50 } else { limit }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, actor_id, actor_name, action, entity_type, entity_id, before_version, after_version, reason, source, request_id, created_at FROM audit_events ORDER BY created_at DESC LIMIT ?",
  )
  bind_int(stmt, 1, safe_limit)
  let items : Array[Json] = []
  try {
    while stmt.step() {
      let et = col_str(stmt, 4)
      if entity_type != "" && et != entity_type {
        continue
      }
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(stmt, 0))
      m["actor_id"] = Json::number(col_int(stmt, 1).to_double())
      m["actor_name"] = Json::string(col_str(stmt, 2))
      m["action"] = Json::string(col_str(stmt, 3))
      m["entity_type"] = Json::string(et)
      m["entity_id"] = Json::string(col_str(stmt, 5))
      m["before_version"] = Json::number(col_int(stmt, 6).to_double())
      m["after_version"] = Json::number(col_int(stmt, 7).to_double())
      m["reason"] = Json::string(col_str(stmt, 8))
      m["source"] = Json::string(col_str(stmt, 9))
      m["request_id"] = Json::string(col_str(stmt, 10))
      m["created_at"] = Json::string(col_str(stmt, 11))
      items.push(Json::object(m))
    }
  } catch { _ => () }
  stmt.finalize() catch { _ => () }
  Json::array(items)
}

///|
pub fn Store::get_settings(self : Store) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT value_json FROM cs_settings WHERE key = 'workspace_org'")
  let mut raw = "{\"org_name\":\"启程软件服务\",\"renewal_reminder_days\":[90,60,30],\"low_activity_threshold\":60,\"low_activity_consecutive_periods\":2}"
  if step_row(stmt) {
    raw = col_str(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  @json.parse(raw) catch { _ => Json::object(Map([])) }
}

///|
pub fn Store::update_settings(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  if !actor.can_manage() {
    raise @plugin_kit.Forbidden("仅管理员或客户成功主管可修改系统配置")
  }
  let raw = Json::object(body).stringify()
  let upd = prepare_stmt(
    self.conn,
    "INSERT OR REPLACE INTO cs_settings(key, value_json, updated_at) VALUES ('workspace_org', ?, ?)",
  )
  bind_str(upd, 1, raw)
  bind_str(upd, 2, @plugin_kit.now_iso())
  step_and_finalize(upd)
  self.write_audit(actor, "settings.update", "settings", "workspace_org")
  self.get_settings()
}

// ============================================================
// Federated Unified Search (§1.5)
// ============================================================

///|
fn cs_escape_like(raw : String) -> String {
  let buf = StringBuilder()
  for ch in raw {
    if ch == '\\' || ch == '%' || ch == '_' {
      buf.write_char('\\')
    }
    buf.write_char(ch)
  }
  buf.to_string()
}

///|
fn cs_search_tag(name : String, tone : String) -> Json {
  let m : Map[String, Json] = Map([])
  m["name"] = Json::string(name)
  m["tone"] = Json::string(tone)
  Json::object(m)
}

///|
priv struct CsSearchHit {
  id : String
  title : String
  desc : String
  activity : String
  tags : Array[Json]
  query : Map[String, Json]
  priority : Int32
}

///|
fn CsSearchHit::to_entry_json(self : CsSearchHit) -> Json {
  let open_obj : Map[String, Json] = Map([])
  open_obj["key"] = Json::string("home")
  open_obj["query"] = Json::object(self.query)

  let e : Map[String, Json] = Map([])
  e["id"] = Json::string(self.id)
  e["title"] = Json::string(self.title)
  e["desc"] = Json::string(self.desc)
  e["activity"] = Json::string(self.activity)
  e["icon"] = Json::string("")
  e["tags"] = Json::array(self.tags)
  e["open"] = Json::object(open_obj)
  Json::object(e)
}

///|
pub fn Store::unified_search(
  self : Store,
  _actor : AuthUser,
  term : String,
  is_en : Bool,
  limit : Int32,
  offset : Int32,
) -> (Array[Json], Bool) raise @plugin_kit.ApiFail {
  let clean = term.trim().to_owned()
  if clean == "" {
    return ([], false)
  }
  let pat = "%\{cs_escape_like(clean)}%"
  let cap = offset + limit + 1
  let hits : Array[CsSearchHit] = []

  // 1) Customers (exclude merged; never expose sensitive phone/email or reference_amount_minor)
  let c_stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, name, segment, csm_name, status, success_goal, updated_at FROM customers WHERE status != 'merged' AND (code LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\' OR external_key LIKE ? ESCAPE '\\' OR csm_name LIKE ? ESCAPE '\\' OR success_goal LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM service_instances si WHERE si.customer_id = customers.id AND (si.product_name LIKE ? ESCAPE '\\' OR si.contract_ref LIKE ? ESCAPE '\\'))) ORDER BY updated_at DESC, id ASC LIMIT ?",
  )
  for i in 1..<=7 {
    bind_str(c_stmt, i, pat)
  }
  bind_int(c_stmt, 8, cap)
  try {
    while c_stmt.step() {
      let id = col_str(c_stmt, 0)
      let code = col_str(c_stmt, 1)
      let name = col_str(c_stmt, 2)
      let seg = col_str(c_stmt, 3)
      let csm_name = col_str(c_stmt, 4)
      let goal = col_str(c_stmt, 6)
      let updated_at = col_str(c_stmt, 7)

      let (_, _, _, band, _) = self.latest_customer_snapshot(id)
      let (_, prod_name, end_on, _, _, _) = self.primary_service_summary(id)

      let title = if code != "" { "\{code} · \{name}" } else { name }
      let parts : Array[String] = []
      if prod_name != "" {
        parts.push(prod_name)
      }
      if csm_name != "" {
        parts.push("CSM: \{csm_name}")
      }
      if goal != "" {
        parts.push(goal)
      }
      if end_on != "" && parts.length() < 3 {
        parts.push(if is_en { "Renewal: \{end_on}" } else { "续约日：\{end_on}" })
      }
      let (band_label, band_tone) = match band {
        "green" => (if is_en { "Healthy" } else { "健康" }, "success")
        "yellow" => (if is_en { "Watch" } else { "关注" }, "warning")
        "red" => (if is_en { "At Risk" } else { "高危" }, "danger")
        _ => (if is_en { "Unknown" } else { "待评估" }, "muted")
      }
      let seg_label = match seg {
        "enterprise" => if is_en { "Enterprise" } else { "大型企业" }
        "growth" => if is_en { "Growth" } else { "成长型" }
        "smb" => if is_en { "SMB" } else { "中小企业" }
        _ => seg
      }
      let tags : Array[Json] = [
        cs_search_tag(if is_en { "Account" } else { "客户档案" }, "info"),
        cs_search_tag(band_label, band_tone),
        cs_search_tag(seg_label, "muted"),
      ]
      let q : Map[String, Json] = Map([])
      q["tab"] = Json::string("portfolio")
      q["customer_id"] = Json::string(id)
      hits.push({
        id: "customer_\{id}",
        title,
        desc: parts.join(" · "),
        activity: updated_at,
        tags,
        query: q,
        priority: 1,
      })
    }
  } catch {
    e => {
      c_stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("CS customer search failed: \{@debug.to_string(e)}")
    }
  }
  c_stmt.finalize() catch { _ => () }

  // 2) Success Plans (and their milestones)
  let p_stmt = prepare_stmt(
    self.conn,
    "SELECT p.id, p.customer_id, p.template_version, p.goal, p.owner_name, p.status, p.updated_at, c.name, c.code FROM success_plans p JOIN customers c ON c.id = p.customer_id WHERE c.status != 'merged' AND (p.goal LIKE ? ESCAPE '\\' OR p.template_version LIKE ? ESCAPE '\\' OR p.owner_name LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\' OR c.code LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM milestones m WHERE m.plan_id = p.id AND (m.title LIKE ? ESCAPE '\\' OR m.target LIKE ? ESCAPE '\\'))) ORDER BY p.updated_at DESC, p.id ASC LIMIT ?",
  )
  for i in 1..<=7 {
    bind_str(p_stmt, i, pat)
  }
  bind_int(p_stmt, 8, cap)
  try {
    while p_stmt.step() {
      let id = col_str(p_stmt, 0)
      let customer_id = col_str(p_stmt, 1)
      let tpl = col_str(p_stmt, 2)
      let goal = col_str(p_stmt, 3)
      let owner_name = col_str(p_stmt, 4)
      let status = col_str(p_stmt, 5)
      let updated_at = col_str(p_stmt, 6)
      let cname = col_str(p_stmt, 7)
      let ccode = col_str(p_stmt, 8)

      let parts : Array[String] = []
      if cname != "" {
        parts.push(if ccode != "" { "\{cname} (\{ccode})" } else { cname })
      }
      if owner_name != "" {
        parts.push(owner_name)
      }
      if tpl != "" {
        parts.push(tpl)
      }
      let (st_label, st_tone) = match status {
        "active" => (if is_en { "Active" } else { "进行中" }, "info")
        "completed" => (if is_en { "Completed" } else { "已完成" }, "success")
        "aborted" => (if is_en { "Aborted" } else { "已中止" }, "danger")
        _ => (if is_en { "Draft" } else { "草稿" }, "muted")
      }
      let tags : Array[Json] = [
        cs_search_tag(if is_en { "Success Plan" } else { "成功计划" }, "info"),
        cs_search_tag(st_label, st_tone),
      ]
      let q : Map[String, Json] = Map([])
      q["tab"] = Json::string("plans")
      q["customer_id"] = Json::string(customer_id)
      q["detail_tab"] = Json::string("plans")
      q["plan_id"] = Json::string(id)
      hits.push({
        id: "plan_\{id}",
        title: goal,
        desc: parts.join(" · "),
        activity: updated_at,
        tags,
        query: q,
        priority: 2,
      })
    }
  } catch {
    e => {
      p_stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("CS plan search failed: \{@debug.to_string(e)}")
    }
  }
  p_stmt.finalize() catch { _ => () }

  // 3) Risk Signals
  let s_stmt = prepare_stmt(
    self.conn,
    "SELECT s.id, s.customer_id, s.rule_key, s.state, s.severity, s.title, s.detail, s.next_action, s.updated_at, c.name FROM signals s JOIN customers c ON c.id = s.customer_id WHERE (s.title LIKE ? ESCAPE '\\' OR s.detail LIKE ? ESCAPE '\\' OR s.rule_key LIKE ? ESCAPE '\\' OR s.next_action LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\' OR c.code LIKE ? ESCAPE '\\') ORDER BY s.updated_at DESC, s.id ASC LIMIT ?",
  )
  for i in 1..<=6 {
    bind_str(s_stmt, i, pat)
  }
  bind_int(s_stmt, 7, cap)
  try {
    while s_stmt.step() {
      let id = col_str(s_stmt, 0)
      let customer_id = col_str(s_stmt, 1)
      let state = col_str(s_stmt, 3)
      let severity = col_str(s_stmt, 4)
      let title = col_str(s_stmt, 5)
      let detail = col_str(s_stmt, 6)
      let next_action = col_str(s_stmt, 7)
      let updated_at = col_str(s_stmt, 8)
      let cname = col_str(s_stmt, 9)

      let parts : Array[String] = []
      if cname != "" {
        parts.push(cname)
      }
      if detail != "" {
        parts.push(detail)
      } else if next_action != "" {
        parts.push(next_action)
      }
      let sev_tone = if severity == "critical" { "danger" } else { "warning" }
      let (st_label, st_tone) = match state {
        "open" => (if is_en { "Open" } else { "待处理" }, "danger")
        "acknowledged" => (if is_en { "Acknowledged" } else { "已认领" }, "warning")
        "resolved" => (if is_en { "Resolved" } else { "已解决" }, "success")
        _ => (state, "muted")
      }
      let tags : Array[Json] = [
        cs_search_tag(if is_en { "Risk Signal" } else { "风险信号" }, sev_tone),
        cs_search_tag(st_label, st_tone),
      ]
      let q : Map[String, Json] = Map([])
      q["tab"] = Json::string("signals")
      q["customer_id"] = Json::string(customer_id)
      hits.push({
        id: "signal_\{id}",
        title,
        desc: parts.join(" · "),
        activity: updated_at,
        tags,
        query: q,
        priority: 3,
      })
    }
  } catch {
    e => {
      s_stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("CS signal search failed: \{@debug.to_string(e)}")
    }
  }
  s_stmt.finalize() catch { _ => () }

  // 4) Recovery Playbooks
  let pb_stmt = prepare_stmt(
    self.conn,
    "SELECT pb.id, pb.customer_id, pb.title, pb.reason, pb.owner_name, pb.status, pb.updated_at, c.name FROM playbooks pb JOIN customers c ON c.id = pb.customer_id WHERE (pb.title LIKE ? ESCAPE '\\' OR pb.reason LIKE ? ESCAPE '\\' OR pb.owner_name LIKE ? ESCAPE '\\' OR pb.escalation_path LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\' OR c.code LIKE ? ESCAPE '\\') ORDER BY pb.updated_at DESC, pb.id ASC LIMIT ?",
  )
  for i in 1..<=6 {
    bind_str(pb_stmt, i, pat)
  }
  bind_int(pb_stmt, 7, cap)
  try {
    while pb_stmt.step() {
      let id = col_str(pb_stmt, 0)
      let customer_id = col_str(pb_stmt, 1)
      let title = col_str(pb_stmt, 2)
      let reason = col_str(pb_stmt, 3)
      let owner_name = col_str(pb_stmt, 4)
      let status = col_str(pb_stmt, 5)
      let updated_at = col_str(pb_stmt, 6)
      let cname = col_str(pb_stmt, 7)

      let parts : Array[String] = []
      if cname != "" {
        parts.push(cname)
      }
      if owner_name != "" {
        parts.push(owner_name)
      }
      if reason != "" {
        parts.push(reason)
      }
      let (st_label, st_tone) = match status {
        "active" => (if is_en { "Active" } else { "执行中" }, "info")
        "completed" => (if is_en { "Completed" } else { "已完成" }, "success")
        _ => (if is_en { "Aborted" } else { "已中止" }, "muted")
      }
      let tags : Array[Json] = [
        cs_search_tag(if is_en { "Playbook" } else { "挽回计划" }, "warning"),
        cs_search_tag(st_label, st_tone),
      ]
      let q : Map[String, Json] = Map([])
      q["tab"] = Json::string("signals")
      q["customer_id"] = Json::string(customer_id)
      hits.push({
        id: "playbook_\{id}",
        title,
        desc: parts.join(" · "),
        activity: updated_at,
        tags,
        query: q,
        priority: 4,
      })
    }
  } catch {
    e => {
      pb_stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("CS playbook search failed: \{@debug.to_string(e)}")
    }
  }
  pb_stmt.finalize() catch { _ => () }

  // 5) Renewal Cycles (never expose reference_amount_minor)
  let r_stmt = prepare_stmt(
    self.conn,
    "SELECT r.id, r.customer_id, r.cycle_key, r.due_on, r.owner_name, r.status, r.blocker, r.external_contract_ref, r.updated_at, c.name, si.product_name FROM renewal_cycles r JOIN customers c ON c.id = r.customer_id JOIN service_instances si ON si.id = r.service_id WHERE (r.cycle_key LIKE ? ESCAPE '\\' OR r.blocker LIKE ? ESCAPE '\\' OR r.external_contract_ref LIKE ? ESCAPE '\\' OR r.owner_name LIKE ? ESCAPE '\\' OR r.outcome_reason LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\' OR c.code LIKE ? ESCAPE '\\' OR si.product_name LIKE ? ESCAPE '\\') ORDER BY r.updated_at DESC, r.id ASC LIMIT ?",
  )
  for i in 1..<=8 {
    bind_str(r_stmt, i, pat)
  }
  bind_int(r_stmt, 9, cap)
  try {
    while r_stmt.step() {
      let id = col_str(r_stmt, 0)
      let customer_id = col_str(r_stmt, 1)
      let cycle_key = col_str(r_stmt, 2)
      let due_on = col_str(r_stmt, 3)
      let owner_name = col_str(r_stmt, 4)
      let status = col_str(r_stmt, 5)
      let blocker = col_str(r_stmt, 6)
      let updated_at = col_str(r_stmt, 8)
      let cname = col_str(r_stmt, 9)
      let prod_name = col_str(r_stmt, 10)

      let title = "\{cname} · \{cycle_key}"
      let parts : Array[String] = []
      if prod_name != "" {
        parts.push(prod_name)
      }
      if due_on != "" {
        parts.push(if is_en { "Due: \{due_on}" } else { "到期：\{due_on}" })
      }
      if owner_name != "" {
        parts.push(owner_name)
      }
      if blocker != "" {
        parts.push(blocker)
      }
      let (st_label, st_tone) = match status {
        "renewed" => (if is_en { "Renewed" } else { "已续约" }, "success")
        "churned" => (if is_en { "Churned" } else { "已流失" }, "danger")
        "pending_confirmation" =>
          (if is_en { "Pending" } else { "待确认" }, "warning")
        "deferred" => (if is_en { "Deferred" } else { "待复访" }, "warning")
        "engaging" => (if is_en { "Engaging" } else { "跟进中" }, "info")
        _ => (if is_en { "Upcoming" } else { "待启动" }, "muted")
      }
      let tags : Array[Json] = [
        cs_search_tag(if is_en { "Renewal" } else { "续约周期" }, "info"),
        cs_search_tag(st_label, st_tone),
      ]
      let q : Map[String, Json] = Map([])
      q["tab"] = Json::string("renewals")
      q["customer_id"] = Json::string(customer_id)
      hits.push({
        id: "renewal_\{id}",
        title,
        desc: parts.join(" · "),
        activity: updated_at,
        tags,
        query: q,
        priority: 5,
      })
    }
  } catch {
    e => {
      r_stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("CS renewal search failed: \{@debug.to_string(e)}")
    }
  }
  r_stmt.finalize() catch { _ => () }

  hits.sort_by(fn(a, b) {
    if a.activity != b.activity {
      b.activity.compare(a.activity)
    } else if a.priority != b.priority {
      a.priority.compare(b.priority)
    } else {
      a.id.compare(b.id)
    }
  })

  let total = hits.length()
  let start = if offset < 0 { 0 } else { offset }
  if start >= total {
    return ([], false)
  }
  let end = if start + limit < total { start + limit } else { total }
  let entries : Array[Json] = []
  for i in start..<end {
    entries.push(hits[i].to_entry_json())
  }
  (entries, total > start + limit)
}
