///|
/// IT Revocation execution lists, task dispatch/report, independent multi-path snapshot verification (AR-04),
/// partial snapshot `unknown` handling (AR-06), verifier != executor (AR-07),
/// permission drift & supplemental reviews without altering original denominator (AR-06),
/// metrics/dashboard (AR-05), and generic C5 ops (imports, exports, jobs, files, audit, settings, templates, drafts).

///|
/// Create controlled IT revocation execution list for decided revoke/downgrade items (NEVER includes unresolved conflicts!).
pub fn Store::create_execution_list(
  self : Store,
  actor : AuthUser,
  campaign_id : String,
  body : Map[String, Json],
  req_id : String,
) -> Json raise @plugin_kit.ApiFail {
  if !(actor.is_admin || actor.is_campaign_owner || actor.is_executor) {
    raise @plugin_kit.Forbidden("仅管理员、活动负责人或 IT 执行员可生成回收执行清单")
  }
  let q = prepare_stmt(
    self.conn,
    "SELECT domain_id, code, status FROM campaigns WHERE id = ? AND workspace_id = ?",
  )
  bind_str(q, 1, campaign_id)
  bind_str(q, 2, actor.workspace_id)
  let mut dom = ""
  let mut ccode = ""
  let mut cst = ""
  try {
    if q.step() {
      dom = col_str(q, 0)
      ccode = col_str(q, 1)
      cst = col_str(q, 2)
    }
  } catch {
    e => {
      finish_stmt(q)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(q)
  if dom == "" || !actor.can_access_domain(dom) {
    raise @plugin_kit.NotFound("复核活动不存在或无访问权限")
  }

  let note = json_str(body, "note", "受控 IT 撤权执行清单（生成清单不代表撤权已成功）")
  let list_id = self.next_id("exl")
  let list_code = "EXL-\{ccode}-\{@plugin_kit.now_ms() % 10000L}"
  let now = @plugin_kit.now_iso()

  // Count eligible revocation tasks (only from decided items — NEVER conflict items!)
  let tq = prepare_stmt(
    self.conn,
    "SELECT rt.id FROM revocation_tasks rt JOIN review_items ri ON ri.id = rt.item_id WHERE rt.campaign_id = ? AND ri.status = 'decided' AND rt.status IN ('pending','dispatched','failed')",
  )
  bind_str(tq, 1, campaign_id)
  let task_ids : Array[String] = []
  try {
    while tq.step() {
      task_ids.push(col_str(tq, 0))
    }
  } catch {
    e => {
      finish_stmt(tq)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(tq)

  // Count skipped conflict items so caller sees clearly why they were excluded (AR-03)
  let cq = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM review_items WHERE campaign_id = ? AND status = 'conflict'",
  )
  bind_str(cq, 1, campaign_id)
  let mut conflict_excluded = 0
  try {
    if cq.step() {
      conflict_excluded = col_int(cq, 0)
    }
  } catch {
    _ => ()
  }
  finish_stmt(cq)

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO execution_lists(id, workspace_id, domain_id, campaign_id, code, item_count, note, created_by, created_by_name, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(ins, 1, list_id)
    bind_str(ins, 2, actor.workspace_id)
    bind_str(ins, 3, dom)
    bind_str(ins, 4, campaign_id)
    bind_str(ins, 5, list_code)
    bind_int(ins, 6, task_ids.length())
    bind_str(ins, 7, note)
    bind_int(ins, 8, actor.userid)
    bind_str(ins, 9, actor.nickname)
    bind_str(ins, 10, now)
    step_and_finalize(ins)

    for tid in task_ids {
      let ut = prepare_stmt(
        self.conn,
        "UPDATE revocation_tasks SET execution_list_id = ?, updated_at = ? WHERE id = ? AND execution_list_id = ''",
      )
      bind_str(ut, 1, list_id)
      bind_str(ut, 2, now)
      bind_str(ut, 3, tid)
      step_and_finalize(ut)
    }

    if cst == "running" && task_ids.length() > 0 {
      let uc = prepare_stmt(
        self.conn,
        "UPDATE campaigns SET status = 'collecting_execution', updated_at = ?, row_version = row_version + 1 WHERE id = ?",
      )
      bind_str(uc, 1, now)
      bind_str(uc, 2, campaign_id)
      step_and_finalize(uc)
    }

    self.append_audit(
      dom,
      "execution_list",
      list_id,
      actor,
      "revocation.create_execution_list",
      "{}",
      "{\"code\":\"\{list_code}\",\"itemCount\":\{task_ids.length()},\"conflictExcluded\":\{conflict_excluded}}",
      note,
      req_id,
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }

  let res : Map[String, Json] = Map([])
  res["id"] = Json::string(list_id)
  res["code"] = Json::string(list_code)
  res["campaignId"] = Json::string(campaign_id)
  res["itemCount"] = Json::number(task_ids.length().to_double())
  res["taskIds"] = Json::array(task_ids.map(Json::string))
  res["conflictExcludedCount"] = Json::number(conflict_excluded.to_double())
  res["note"] = Json::string(note)
  res["createdAt"] = Json::string(now)
  Json::object(res)
}

///|
pub fn Store::list_revocation_tasks(
  self : Store,
  actor : AuthUser,
  campaign_id~ : String = "",
  status_filter~ : String = "",
) -> Array[Json] raise @plugin_kit.ApiFail {
  let out : Array[Json] = []
  let mask_pii = actor.is_auditor && !actor.is_admin && !actor.is_campaign_owner
  let sql = if campaign_id != "" {
    "SELECT rt.id, rt.domain_id, rt.campaign_id, c.code, c.system_id, s.code, rt.item_id, rt.decision_id, rt.principal_id, p.external_account_id, p.display_name, p.department, p.employment_status, rt.entitlement_id, e.resource_key, e.permission_key, e.title, e.risk_level, rt.effective_key, rt.action_type, rt.target_permission, rt.required_paths_json, rt.removed_paths_json, rt.executor_id, rt.executor_name, rt.external_ticket, rt.execution_list_id, rt.status, rt.latest_verification_result, rt.created_at, rt.updated_at, rt.row_version FROM revocation_tasks rt JOIN campaigns c ON c.id = rt.campaign_id JOIN review_systems s ON s.id = c.system_id JOIN principals p ON p.id = rt.principal_id JOIN entitlements e ON e.id = rt.entitlement_id WHERE rt.workspace_id = ? AND rt.campaign_id = ? ORDER BY rt.updated_at DESC"
  } else {
    "SELECT rt.id, rt.domain_id, rt.campaign_id, c.code, c.system_id, s.code, rt.item_id, rt.decision_id, rt.principal_id, p.external_account_id, p.display_name, p.department, p.employment_status, rt.entitlement_id, e.resource_key, e.permission_key, e.title, e.risk_level, rt.effective_key, rt.action_type, rt.target_permission, rt.required_paths_json, rt.removed_paths_json, rt.executor_id, rt.executor_name, rt.external_ticket, rt.execution_list_id, rt.status, rt.latest_verification_result, rt.created_at, rt.updated_at, rt.row_version FROM revocation_tasks rt JOIN campaigns c ON c.id = rt.campaign_id JOIN review_systems s ON s.id = c.system_id JOIN principals p ON p.id = rt.principal_id JOIN entitlements e ON e.id = rt.entitlement_id WHERE rt.workspace_id = ? ORDER BY rt.updated_at DESC"
  }
  let stmt = prepare_stmt(self.conn, sql)
  bind_str(stmt, 1, actor.workspace_id)
  if campaign_id != "" {
    bind_str(stmt, 2, campaign_id)
  }
  let rows : Array[Map[String, Json]] = []
  try {
    while stmt.step() {
      let dom = col_str(stmt, 1)
      if !actor.can_access_domain(dom) {
        continue
      }
      let st = col_str(stmt, 27)
      if status_filter != "" && status_filter != "all" && st != status_filter {
        continue
      }
      let raw_acc = col_str(stmt, 9)
      let raw_disp = col_str(stmt, 10)
      let exec_id = col_int(stmt, 23)
      let actions : Array[String] = []
      if !actor.is_auditor {
        if (st == "pending" || st == "failed") &&
          (actor.is_executor || actor.is_admin || actor.is_campaign_owner) {
          actions.push("dispatch")
        }
        if (st == "pending" || st == "dispatched" || st == "failed") &&
          (actor.is_executor || actor.is_admin) {
          actions.push("report")
        }
        if (st == "reported_done" || st == "dispatched" || st == "failed") &&
          (actor.is_verifier || actor.is_admin || actor.is_campaign_owner) &&
          exec_id != actor.userid {
          actions.push("verify")
        }
      }

      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(stmt, 0))
      m["domainId"] = Json::string(dom)
      m["campaignId"] = Json::string(col_str(stmt, 2))
      m["campaignCode"] = Json::string(col_str(stmt, 3))
      m["systemId"] = Json::string(col_str(stmt, 4))
      m["systemCode"] = Json::string(col_str(stmt, 5))
      m["itemId"] = Json::string(col_str(stmt, 6))
      m["decisionId"] = Json::string(col_str(stmt, 7))
      m["principalId"] = Json::string(col_str(stmt, 8))
      m["externalAccountId"] = Json::string(
        if mask_pii { mask_account_id(raw_acc) } else { raw_acc },
      )
      m["displayName"] = Json::string(
        if mask_pii { mask_account_id(raw_disp) } else { raw_disp },
      )
      m["department"] = Json::string(col_str(stmt, 11))
      m["employmentStatus"] = Json::string(col_str(stmt, 12))
      m["entitlementId"] = Json::string(col_str(stmt, 13))
      m["resourceKey"] = Json::string(col_str(stmt, 14))
      m["permissionKey"] = Json::string(col_str(stmt, 15))
      m["entitlementTitle"] = Json::string(col_str(stmt, 16))
      m["riskLevel"] = Json::string(col_str(stmt, 17))
      m["effectiveKey"] = Json::string(col_str(stmt, 18))
      m["actionType"] = Json::string(col_str(stmt, 19))
      m["targetPermission"] = Json::string(col_str(stmt, 20))
      m["requiredPaths"] = Json::array(
        parse_json_str_array(col_str(stmt, 21)).map(Json::string),
      )
      m["removedPaths"] = Json::array(
        parse_json_str_array(col_str(stmt, 22)).map(Json::string),
      )
      m["executorId"] = Json::number(exec_id.to_double())
      m["executorName"] = Json::string(col_str(stmt, 24))
      m["externalTicket"] = Json::string(col_str(stmt, 25))
      m["executionListId"] = Json::string(col_str(stmt, 26))
      m["status"] = Json::string(st)
      m["latestVerificationResult"] = Json::string(col_str(stmt, 28))
      m["createdAt"] = Json::string(col_str(stmt, 29))
      m["updatedAt"] = Json::string(col_str(stmt, 30))
      m["version"] = Json::number(col_int(stmt, 31).to_double())
      m["allowedActions"] = Json::array(actions.map(Json::string))
      rows.push(m)
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)

  // Attach attempts & verification logs per task
  for m in rows {
    let tid = json_str(m, "id", "")
    let attempts : Array[Json] = []
    let aq = prepare_stmt(
      self.conn,
      "SELECT id, executor_id, executor_name, removed_paths_json, result, external_ticket, evidence_file_id, notes, executed_at FROM execution_attempts WHERE task_id = ? ORDER BY executed_at DESC",
    )
    bind_str(aq, 1, tid)
    try {
      while aq.step() {
        let a : Map[String, Json] = Map([])
        a["id"] = Json::string(col_str(aq, 0))
        a["executorId"] = Json::number(col_int(aq, 1).to_double())
        a["executorName"] = Json::string(col_str(aq, 2))
        a["removedPaths"] = Json::array(
          parse_json_str_array(col_str(aq, 3)).map(Json::string),
        )
        a["result"] = Json::string(col_str(aq, 4))
        a["externalTicket"] = Json::string(col_str(aq, 5))
        a["evidenceFileId"] = Json::string(col_str(aq, 6))
        a["notes"] = Json::string(col_str(aq, 7))
        a["executedAt"] = Json::string(col_str(aq, 8))
        attempts.push(Json::object(a))
      }
    } catch {
      _ => ()
    }
    finish_stmt(aq)

    let verifs : Array[Json] = []
    let vq = prepare_stmt(
      self.conn,
      "SELECT id, snapshot_id, verifier_id, verifier_name, remaining_paths_json, result, reason, evidence_file_id, verified_at FROM verification_results WHERE task_id = ? ORDER BY verified_at DESC",
    )
    bind_str(vq, 1, tid)
    try {
      while vq.step() {
        let v : Map[String, Json] = Map([])
        v["id"] = Json::string(col_str(vq, 0))
        v["snapshotId"] = Json::string(col_str(vq, 1))
        v["verifierId"] = Json::number(col_int(vq, 2).to_double())
        v["verifierName"] = Json::string(col_str(vq, 3))
        v["remainingPaths"] = Json::array(
          parse_json_str_array(col_str(vq, 4)).map(Json::string),
        )
        v["result"] = Json::string(col_str(vq, 5))
        v["reason"] = Json::string(col_str(vq, 6))
        v["evidenceFileId"] = Json::string(col_str(vq, 7))
        v["verifiedAt"] = Json::string(col_str(vq, 8))
        verifs.push(Json::object(v))
      }
    } catch {
      _ => ()
    }
    finish_stmt(vq)

    m["attempts"] = Json::array(attempts)
    m["verifications"] = Json::array(verifs)
    out.push(Json::object(m))
  }
  out
}

///|
/// IT executor dispatches / claims a revocation task with external ticket ref.
/// Note: `dispatched` NEVER counts as verified or completed!
pub fn Store::dispatch_revocation_task(
  self : Store,
  actor : AuthUser,
  task_id : String,
  body : Map[String, Json],
  req_id : String,
) -> Json raise @plugin_kit.ApiFail {
  if !(actor.is_executor || actor.is_admin || actor.is_campaign_owner) {
    raise @plugin_kit.Forbidden("仅 IT 执行员或管理员可领办回收任务")
  }
  let q = prepare_stmt(
    self.conn,
    "SELECT domain_id, status, row_version FROM revocation_tasks WHERE id = ? AND workspace_id = ?",
  )
  bind_str(q, 1, task_id)
  bind_str(q, 2, actor.workspace_id)
  let mut dom = ""
  let mut st = ""
  let mut cur_ver = 0
  try {
    if q.step() {
      dom = col_str(q, 0)
      st = col_str(q, 1)
      cur_ver = col_int(q, 2)
    }
  } catch {
    e => {
      finish_stmt(q)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(q)
  if dom == "" || !actor.can_access_domain(dom) {
    raise @plugin_kit.NotFound("回收任务不存在或无访问权限")
  }
  if st == "verified" {
    raise @plugin_kit.Conflict("TASK_ALREADY_VERIFIED", "该回收任务已独立核验通过")
  }
  let exec_id = json_int_opt(body, "executorId", "executor_id", actor.userid)
  let exec_name = json_str_opt(
    body,
    "executorName",
    "executor_name",
    actor.nickname,
  )
  let ticket = json_str_opt(body, "externalTicket", "external_ticket", "")
    .trim()
    .to_owned()
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE revocation_tasks SET executor_id = ?, executor_name = ?, external_ticket = CASE WHEN ? != '' THEN ? ELSE external_ticket END, status = 'dispatched', updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
  )
  bind_int(upd, 1, exec_id)
  bind_str(upd, 2, exec_name)
  bind_str(upd, 3, ticket)
  bind_str(upd, 4, ticket)
  bind_str(upd, 5, now)
  bind_str(upd, 6, task_id)
  bind_int(upd, 7, cur_ver)
  step_and_finalize(upd)

  self.append_audit(
    dom,
    "revocation_task",
    task_id,
    actor,
    "revocation.dispatch",
    "{\"status\":\"\{st}\"}",
    "{\"status\":\"dispatched\",\"executorId\":\{exec_id},\"externalTicket\":\"\{ticket}\"}",
    "IT 领办回收任务",
    req_id,
  )
  let res : Map[String, Json] = Map([])
  res["taskId"] = Json::string(task_id)
  res["status"] = Json::string("dispatched")
  res["executorId"] = Json::number(exec_id.to_double())
  res["executorName"] = Json::string(exec_name)
  res["externalTicket"] = Json::string(ticket)
  res["version"] = Json::number((cur_ver + 1).to_double())
  Json::object(res)
}

///|
/// IT executor reports execution result & removed paths.
/// Moves task to `reported_done` (or `failed`), NEVER directly to `verified`!
pub fn Store::report_revocation_execution(
  self : Store,
  actor : AuthUser,
  task_id : String,
  body : Map[String, Json],
  req_id : String,
) -> Json raise @plugin_kit.ApiFail {
  if !(actor.is_executor || actor.is_admin) {
    raise @plugin_kit.Forbidden("仅 IT 执行员可登记撤权执行结果")
  }
  let q = prepare_stmt(
    self.conn,
    "SELECT domain_id, campaign_id, status, removed_paths_json, external_ticket, row_version FROM revocation_tasks WHERE id = ? AND workspace_id = ?",
  )
  bind_str(q, 1, task_id)
  bind_str(q, 2, actor.workspace_id)
  let mut dom = ""
  let mut camp_id = ""
  let mut st = ""
  let mut prev_removed = "[]"
  let mut prev_ticket = ""
  let mut cur_ver = 0
  try {
    if q.step() {
      dom = col_str(q, 0)
      camp_id = col_str(q, 1)
      st = col_str(q, 2)
      prev_removed = col_str(q, 3)
      prev_ticket = col_str(q, 4)
      cur_ver = col_int(q, 5)
    }
  } catch {
    e => {
      finish_stmt(q)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(q)
  if dom == "" || !actor.can_access_domain(dom) {
    raise @plugin_kit.NotFound("回收任务不存在或无访问权限")
  }
  if st == "verified" {
    raise @plugin_kit.Conflict("TASK_ALREADY_VERIFIED", "该回收任务已独立核验通过")
  }

  let rep_result = json_str(body, "result", "reported_done").trim().to_owned()
  if rep_result != "reported_done" && rep_result != "partial" && rep_result != "failed" {
    raise @plugin_kit.BadRequest(
      "INVALID_REPORT_RESULT",
      "执行回报状态仅支持 reported_done / partial / failed",
    )
  }
  let ticket = json_str_opt(body, "externalTicket", "external_ticket", prev_ticket)
    .trim()
    .to_owned()
  let evidence_id = json_str_opt(body, "evidenceFileId", "evidence_file_id", "")
    .trim()
    .to_owned()
  let notes = json_str(body, "notes", "").trim().to_owned()
  let newly_removed = json_str_array(body, "removedPaths")
  let merged_removed = dedup_strings(
    parse_json_str_array(prev_removed) + newly_removed,
  )

  let next_status = if rep_result == "failed" {
    "failed"
  } else if rep_result == "partial" {
    "dispatched"
  } else {
    "reported_done"
  }
  let now = @plugin_kit.now_iso()
  let attempt_id = self.next_id("exa")

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO execution_attempts(id, workspace_id, domain_id, task_id, executor_id, executor_name, removed_paths_json, result, external_ticket, evidence_file_id, notes, executed_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(ins, 1, attempt_id)
    bind_str(ins, 2, actor.workspace_id)
    bind_str(ins, 3, dom)
    bind_str(ins, 4, task_id)
    bind_int(ins, 5, actor.userid)
    bind_str(ins, 6, actor.nickname)
    bind_str(ins, 7, str_array_to_json_str(newly_removed))
    bind_str(ins, 8, rep_result)
    bind_str(ins, 9, ticket)
    bind_str(ins, 10, evidence_id)
    bind_str(ins, 11, notes)
    bind_str(ins, 12, now)
    step_and_finalize(ins)

    let upd = prepare_stmt(
      self.conn,
      "UPDATE revocation_tasks SET executor_id = ?, executor_name = ?, external_ticket = ?, removed_paths_json = ?, status = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
    )
    bind_int(upd, 1, actor.userid)
    bind_str(upd, 2, actor.nickname)
    bind_str(upd, 3, ticket)
    bind_str(upd, 4, str_array_to_json_str(merged_removed))
    bind_str(upd, 5, next_status)
    bind_str(upd, 6, now)
    bind_str(upd, 7, task_id)
    bind_int(upd, 8, cur_ver)
    step_and_finalize(upd)

    if next_status == "reported_done" {
      let uc = prepare_stmt(
        self.conn,
        "UPDATE campaigns SET status = 'verifying', updated_at = ? WHERE id = ? AND status IN ('running','collecting_execution')",
      )
      bind_str(uc, 1, now)
      bind_str(uc, 2, camp_id)
      step_and_finalize(uc)
    }

    self.append_audit(
      dom,
      "revocation_task",
      task_id,
      actor,
      "revocation.report",
      "{\"status\":\"\{st}\"}",
      "{\"status\":\"\{next_status}\",\"removedPaths\":\{str_array_to_json_str(merged_removed)}}",
      notes,
      req_id,
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }

  let res : Map[String, Json] = Map([])
  res["attemptId"] = Json::string(attempt_id)
  res["taskId"] = Json::string(task_id)
  res["status"] = Json::string(next_status)
  res["removedPaths"] = Json::array(merged_removed.map(Json::string))
  res["version"] = Json::number((cur_ver + 1).to_double())
  Json::object(res)
}

///|
/// AR-04, AR-06, AR-07: Independent revocation verification!
/// - AR-07: Verifier MUST NOT be the IT executor (neither task.executor_id nor any execution_attempt.executor_id).
/// - AR-04: When verifying against a snapshot, checks ALL remaining grant paths for `effective_key`.
///   If ANY inheritance path still exists in the snapshot -> result = 'failed', task.status = 'failed'!
/// - AR-06: If the referenced snapshot is PARTIAL (`is_complete = false`) and does NOT cover the principal's department
///   (or has missing coverage), absence of grant MUST yield result = 'unknown', NEVER 'verified'!
/// - Only when a COMPLETE snapshot confirms ZERO remaining paths (or independent manual evidence for low-risk) -> 'verified'.
pub fn Store::verify_revocation_execution(
  self : Store,
  actor : AuthUser,
  task_id : String,
  body : Map[String, Json],
  req_id : String,
) -> Json raise @plugin_kit.ApiFail {
  if !(actor.is_verifier || actor.is_admin || actor.is_campaign_owner) {
    raise @plugin_kit.Forbidden("仅独立复验人或授权负责人可执行回收核验")
  }
  let q = prepare_stmt(
    self.conn,
    "SELECT rt.domain_id, rt.campaign_id, c.system_id, rt.principal_id, p.department, rt.entitlement_id, e.risk_level, rt.effective_key, rt.required_paths_json, rt.executor_id, rt.status, rt.row_version FROM revocation_tasks rt JOIN campaigns c ON c.id = rt.campaign_id JOIN principals p ON p.id = rt.principal_id JOIN entitlements e ON e.id = rt.entitlement_id WHERE rt.id = ? AND rt.workspace_id = ?",
  )
  bind_str(q, 1, task_id)
  bind_str(q, 2, actor.workspace_id)
  let mut dom = ""
  let mut camp_id = ""
  let mut sys_id = ""
  let mut principal_id = ""
  let mut principal_dept = ""
  let mut entitlement_id = ""
  let mut risk_level = "low"
  let mut eff_key = ""
  let mut req_paths_json = "[]"
  let mut exec_id = 0
  let mut st = ""
  let mut cur_ver = 0
  try {
    if q.step() {
      dom = col_str(q, 0)
      camp_id = col_str(q, 1)
      sys_id = col_str(q, 2)
      principal_id = col_str(q, 3)
      principal_dept = col_str(q, 4)
      entitlement_id = col_str(q, 5)
      risk_level = col_str(q, 6)
      eff_key = col_str(q, 7)
      req_paths_json = col_str(q, 8)
      exec_id = col_int(q, 9)
      st = col_str(q, 10)
      cur_ver = col_int(q, 11)
    }
  } catch {
    e => {
      finish_stmt(q)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(q)
  if dom == "" || !actor.can_access_domain(dom) {
    raise @plugin_kit.NotFound("回收任务不存在或无访问权限")
  }
  let _ = (camp_id, principal_id, entitlement_id, req_paths_json)

  // AR-07: IT executor CANNOT verify his own execution!
  if exec_id > 0 && exec_id == actor.userid {
    raise @plugin_kit.Forbidden("职责分离：IT 执行员不能自验本人执行的撤权任务")
  }
  let ex_chk = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM execution_attempts WHERE task_id = ? AND executor_id = ?",
  )
  bind_str(ex_chk, 1, task_id)
  bind_int(ex_chk, 2, actor.userid)
  let mut actor_executed = false
  try {
    if ex_chk.step() {
      actor_executed = col_int(ex_chk, 0) > 0
    }
  } catch {
    _ => ()
  }
  finish_stmt(ex_chk)
  if actor_executed {
    raise @plugin_kit.Forbidden("职责分离：曾提交执行记录的 IT 执行员不能充当独立复验人")
  }

  let snapshot_id = json_str_opt(body, "snapshotId", "snapshot_id", "")
    .trim()
    .to_owned()
  let evidence_id = json_str_opt(body, "evidenceFileId", "evidence_file_id", "")
    .trim()
    .to_owned()
  let manual_result = json_str(body, "result", "").trim().to_owned()
  let reason_in = json_str(body, "reason", "").trim().to_owned()

  let remaining_paths : Array[String] = []
  let mut computed_result = ""
  let mut computed_reason = reason_in

  if snapshot_id != "" {
    // Verify against referenced snapshot (AR-04 & AR-06)
    let sq = prepare_stmt(
      self.conn,
      "SELECT system_id, domain_id, is_complete, covered_departments_json, external_key FROM snapshots WHERE id = ? AND workspace_id = ?",
    )
    bind_str(sq, 1, snapshot_id)
    bind_str(sq, 2, actor.workspace_id)
    let mut s_sys = ""
    let mut s_dom = ""
    let mut s_complete = false
    let mut s_depts_json = "[]"
    let mut s_ext_key = ""
    try {
      if sq.step() {
        s_sys = col_str(sq, 0)
        s_dom = col_str(sq, 1)
        s_complete = col_bool(sq, 2)
        s_depts_json = col_str(sq, 3)
        s_ext_key = col_str(sq, 4)
      }
    } catch {
      e => {
        finish_stmt(sq)
        raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
      }
    }
    finish_stmt(sq)
    if s_dom == "" || !actor.can_access_domain(s_dom) {
      raise @plugin_kit.NotFound("核验引用的权限快照不存在或无权访问")
    }
    if s_sys != sys_id {
      // Snapshot is for a different system -> unknown!
      computed_result = "unknown"
      computed_reason = "快照 \{s_ext_key} 属于其他系统，无法证明目标系统已撤权（结果为 unknown）"
    } else {
      // Check remaining grant paths in this snapshot for `effective_key`
      let pq = prepare_stmt(
        self.conn,
        "SELECT grant_path FROM snapshot_grants WHERE snapshot_id = ? AND effective_key = ?",
      )
      bind_str(pq, 1, snapshot_id)
      bind_str(pq, 2, eff_key)
      try {
        while pq.step() {
          remaining_paths.push(col_str(pq, 0))
        }
      } catch {
        e => {
          finish_stmt(pq)
          raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
        }
      }
      finish_stmt(pq)

      if remaining_paths.length() > 0 {
        // AR-04: At least one inheritance path still grants this effective permission!
        computed_result = "failed"
        computed_reason = "快照 \{s_ext_key} 仍检测到未移除的授权继承路径：\{remaining_paths.join("、")}，复验未通过"
      } else if !s_complete {
        // AR-06: Partial snapshot! Check if principal_dept is covered; if partial snapshot doesn't prove full coverage -> unknown!
        let covered = parse_json_str_array(s_depts_json)
        let dept_covered = principal_dept != "" && covered.contains(principal_dept)
        let _ = dept_covered
        // Even if partial, PRD AR-06 states: "后续快照漏系统、范围不全、来源延迟时结果为 unknown，不当 revoked"
        // And "来源只导出一个部门时，其他权限缺失是 unknown，不当撤权证据"
        if !dept_covered || is_high_risk(risk_level) {
          computed_result = "unknown"
          computed_reason = "快照 \{s_ext_key} 为部分导出（范围不全），缺失记录仅判为 unknown，不得作为撤权成功证据"
        } else {
          computed_result = "unknown"
          computed_reason = "快照 \{s_ext_key} 未声明完整系统覆盖（isComplete=false），结果标为 unknown"
        }
      } else {
        // Complete snapshot AND zero remaining paths!
        computed_result = "verified"
        if computed_reason == "" {
          computed_reason = "经完整快照 \{s_ext_key} 独立核验，全部继承路径均已彻底移除"
        }
      }
    }
  } else {
    // Manual independent verification
    if manual_result != "verified" && manual_result != "failed" && manual_result != "unknown" {
      raise @plugin_kit.BadRequest(
        "VERIFICATION_SNAPSHOT_OR_RESULT_REQUIRED",
        "请指定核验快照 snapshotId 或明确复验结论（verified / failed / unknown）",
      )
    }
    if manual_result == "verified" && is_high_risk(risk_level) && evidence_id == "" {
      raise @plugin_kit.BadRequest(
        "HIGH_RISK_EVIDENCE_REQUIRED",
        "高敏权限人工复验通过必须提供完整新快照 snapshotId 或独立核验证据文件",
      )
    }
    computed_result = manual_result
    if computed_reason == "" {
      computed_reason = "独立人工复验结论：\{manual_result}"
    }
  }

  let next_task_status = match computed_result {
    "verified" => "verified"
    "failed" => "failed"
    _ => "reported_done" // unknown keeps task unverified (never marked verified!)
  }

  let now = @plugin_kit.now_iso()
  let ver_id = self.next_id("ver")
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO verification_results(id, workspace_id, domain_id, task_id, snapshot_id, verifier_id, verifier_name, remaining_paths_json, result, reason, evidence_file_id, verified_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(ins, 1, ver_id)
    bind_str(ins, 2, actor.workspace_id)
    bind_str(ins, 3, dom)
    bind_str(ins, 4, task_id)
    bind_str(ins, 5, snapshot_id)
    bind_int(ins, 6, actor.userid)
    bind_str(ins, 7, actor.nickname)
    bind_str(ins, 8, str_array_to_json_str(remaining_paths))
    bind_str(ins, 9, computed_result)
    bind_str(ins, 10, computed_reason)
    bind_str(ins, 11, evidence_id)
    bind_str(ins, 12, now)
    step_and_finalize(ins)

    let upd = prepare_stmt(
      self.conn,
      "UPDATE revocation_tasks SET status = ?, latest_verification_result = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
    )
    bind_str(upd, 1, next_task_status)
    bind_str(upd, 2, computed_result)
    bind_str(upd, 3, now)
    bind_str(upd, 4, task_id)
    bind_int(upd, 5, cur_ver)
    step_and_finalize(upd)

    self.append_audit(
      dom,
      "revocation_task",
      task_id,
      actor,
      "revocation.verify",
      "{\"status\":\"\{st}\"}",
      "{\"status\":\"\{next_task_status}\",\"result\":\"\{computed_result}\",\"remainingPaths\":\{str_array_to_json_str(remaining_paths)}}",
      computed_reason,
      req_id,
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }

  let res : Map[String, Json] = Map([])
  res["verificationId"] = Json::string(ver_id)
  res["taskId"] = Json::string(task_id)
  res["snapshotId"] = Json::string(snapshot_id)
  res["result"] = Json::string(computed_result)
  res["taskStatus"] = Json::string(next_task_status)
  res["remainingPaths"] = Json::array(remaining_paths.map(Json::string))
  res["reason"] = Json::string(computed_reason)
  res["version"] = Json::number((cur_ver + 1).to_double())
  Json::object(res)
}

///|
/// AR-06: Preview permission drift between campaign baseline snapshot and a new snapshot.
/// Distinguishes complete vs partial snapshots (missing grants in partial snapshot are `unknown`, never `revoked`).
pub fn Store::preview_permission_drift(
  self : Store,
  actor : AuthUser,
  campaign_id : String,
  new_snapshot_id : String,
) -> Json raise @plugin_kit.ApiFail {
  if new_snapshot_id == "" {
    raise @plugin_kit.BadRequest("SNAPSHOT_ID_REQUIRED", "请提供新快照 newSnapshotId")
  }
  let cq = prepare_stmt(
    self.conn,
    "SELECT domain_id, system_id, baseline_snapshot_id, frozen_grant_count FROM campaigns WHERE id = ? AND workspace_id = ?",
  )
  bind_str(cq, 1, campaign_id)
  bind_str(cq, 2, actor.workspace_id)
  let mut dom = ""
  let mut sys_id = ""
  let mut base_snap = ""
  let mut frozen_cnt = 0
  try {
    if cq.step() {
      dom = col_str(cq, 0)
      sys_id = col_str(cq, 1)
      base_snap = col_str(cq, 2)
      frozen_cnt = col_int(cq, 3)
    }
  } catch {
    e => {
      finish_stmt(cq)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(cq)
  if dom == "" || !actor.can_access_domain(dom) {
    raise @plugin_kit.NotFound("复核活动不存在或无访问权限")
  }

  let nsq = prepare_stmt(
    self.conn,
    "SELECT system_id, is_complete, covered_departments_json, external_key FROM snapshots WHERE id = ? AND workspace_id = ?",
  )
  bind_str(nsq, 1, new_snapshot_id)
  bind_str(nsq, 2, actor.workspace_id)
  let mut n_sys = ""
  let mut n_complete = false
  let mut n_depts_json = "[]"
  let mut n_ext_key = ""
  try {
    if nsq.step() {
      n_sys = col_str(nsq, 0)
      n_complete = col_bool(nsq, 1)
      n_depts_json = col_str(nsq, 2)
      n_ext_key = col_str(nsq, 3)
    }
  } catch {
    e => {
      finish_stmt(nsq)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(nsq)
  if n_sys == "" || n_sys != sys_id {
    raise @plugin_kit.BadRequest("SNAPSHOT_SYSTEM_MISMATCH", "新快照不存在或不属于该活动受控系统")
  }

  let base_fps : Map[String, Bool] = Map([])
  let base_effs : Map[String, Bool] = Map([])
  let bq = prepare_stmt(
    self.conn,
    "SELECT sg.grant_fingerprint, sg.effective_key, sg.grant_path, p.external_account_id, p.display_name, p.department, e.title FROM snapshot_grants sg JOIN principals p ON p.id = sg.principal_id JOIN entitlements e ON e.id = sg.entitlement_id WHERE sg.snapshot_id = ?",
  )
  bind_str(bq, 1, base_snap)
  let base_rows : Array[(String, String, String, String, String, String, String)] = []
  try {
    while bq.step() {
      let fp = col_str(bq, 0)
      let ek = col_str(bq, 1)
      base_fps[fp] = true
      base_effs[ek] = true
      base_rows.push((
        fp,
        ek,
        col_str(bq, 2),
        col_str(bq, 3),
        col_str(bq, 4),
        col_str(bq, 5),
        col_str(bq, 6),
      ))
    }
  } catch {
    e => {
      finish_stmt(bq)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(bq)

  let new_fps : Map[String, Bool] = Map([])
  let added_drifts : Array[Json] = []
  let nq = prepare_stmt(
    self.conn,
    "SELECT sg.id, sg.grant_fingerprint, sg.effective_key, sg.grant_path, p.external_account_id, p.display_name, p.department, e.resource_key, e.permission_key, e.title, e.risk_level FROM snapshot_grants sg JOIN principals p ON p.id = sg.principal_id JOIN entitlements e ON e.id = sg.entitlement_id WHERE sg.snapshot_id = ?",
  )
  bind_str(nq, 1, new_snapshot_id)
  try {
    while nq.step() {
      let gid = col_str(nq, 0)
      let fp = col_str(nq, 1)
      let ek = col_str(nq, 2)
      new_fps[fp] = true
      if !base_fps.contains(fp) {
        let kind = if base_effs.contains(ek) { "changed" } else { "added" }
        let d : Map[String, Json] = Map([])
        d["newGrantId"] = Json::string(gid)
        d["effectiveKey"] = Json::string(ek)
        d["grantPath"] = Json::string(col_str(nq, 3))
        d["externalAccountId"] = Json::string(col_str(nq, 4))
        d["displayName"] = Json::string(col_str(nq, 5))
        d["department"] = Json::string(col_str(nq, 6))
        d["resourceKey"] = Json::string(col_str(nq, 7))
        d["permissionKey"] = Json::string(col_str(nq, 8))
        d["entitlementTitle"] = Json::string(col_str(nq, 9))
        d["riskLevel"] = Json::string(col_str(nq, 10))
        d["kind"] = Json::string(kind)
        added_drifts.push(Json::object(d))
      }
    }
  } catch {
    e => {
      finish_stmt(nq)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(nq)

  // Missing in new snapshot: if partial snapshot -> unknown; only if complete -> absent_confirmed
  let covered_depts = parse_json_str_array(n_depts_json)
  let missing_evaluation : Array[Json] = []
  let mut unknown_cnt = 0
  let mut absent_confirmed_cnt = 0
  for br in base_rows {
    let (fp, ek, gpath, acc, disp, dept, etitle) = br
    if !new_fps.contains(fp) {
      let m : Map[String, Json] = Map([])
      m["effectiveKey"] = Json::string(ek)
      m["grantPath"] = Json::string(gpath)
      m["externalAccountId"] = Json::string(acc)
      m["displayName"] = Json::string(disp)
      m["department"] = Json::string(dept)
      m["entitlementTitle"] = Json::string(etitle)
      if !n_complete {
        unknown_cnt = unknown_cnt + 1
        m["status"] = Json::string("unknown")
        m["reason"] = Json::string(
          if covered_depts.length() > 0 && !covered_depts.contains(dept) {
            "新快照仅导出部分部门（未覆盖「\{dept}」），缺失标为 unknown，不当撤权证据"
          } else {
            "新快照为不完整导出（isComplete=false），缺失标为 unknown，不当撤权证据"
          },
        )
      } else {
        absent_confirmed_cnt = absent_confirmed_cnt + 1
        m["status"] = Json::string("absent_confirmed")
        m["reason"] = Json::string("完整新快照确认该授权路径已不存在")
      }
      missing_evaluation.push(Json::object(m))
    }
  }

  let res : Map[String, Json] = Map([])
  res["campaignId"] = Json::string(campaign_id)
  res["baselineSnapshotId"] = Json::string(base_snap)
  res["newSnapshotId"] = Json::string(new_snapshot_id)
  res["newSnapshotKey"] = Json::string(n_ext_key)
  res["isComplete"] = Json::boolean(n_complete)
  res["coveredDepartments"] = Json::array(covered_depts.map(Json::string))
  res["originalCampaignDenominator"] = Json::number(frozen_cnt.to_double())
  res["driftCount"] = Json::number(added_drifts.length().to_double())
  res["drifts"] = Json::array(added_drifts)
  res["unknownMissingCount"] = Json::number(unknown_cnt.to_double())
  res["absentConfirmedCount"] = Json::number(absent_confirmed_cnt.to_double())
  res["missingEvaluation"] = Json::array(missing_evaluation)
  Json::object(res)
}

///|
/// AR-06: Create a supplemental review campaign for detected permission drifts.
/// STRICTLY preserves the original campaign's `frozen_grant_count` (denominator untouched!).
pub fn Store::create_supplemental_review(
  self : Store,
  actor : AuthUser,
  campaign_id : String,
  body : Map[String, Json],
  req_id : String,
) -> Json raise @plugin_kit.ApiFail {
  if !(actor.is_admin || actor.is_campaign_owner) {
    raise @plugin_kit.Forbidden("仅管理员或复核活动负责人可发起漂移补充复核")
  }
  let new_snap_id = json_str_opt(body, "newSnapshotId", "new_snapshot_id", "")
    .trim()
    .to_owned()
  let preview = self.preview_permission_drift(actor, campaign_id, new_snap_id)
  let drifts = match preview {
    Object(pm) =>
      match pm.get("drifts") {
        Some(Array(arr)) => arr
        _ => []
      }
    _ => []
  }
  if drifts.length() == 0 {
    raise @plugin_kit.BadRequest("NO_DRIFT_FOUND", "新快照相比基准快照无新增或变更权限，无需补充复核")
  }

  let cq = prepare_stmt(
    self.conn,
    "SELECT domain_id, code, title, system_id, baseline_snapshot_id, default_manager_id, default_manager_name, default_resource_owner_id, default_resource_owner_name, due_at, frozen_grant_count FROM campaigns WHERE id = ? AND workspace_id = ?",
  )
  bind_str(cq, 1, campaign_id)
  bind_str(cq, 2, actor.workspace_id)
  let mut dom = ""
  let mut orig_code = ""
  let mut orig_title = ""
  let mut sys_id = ""
  let mut base_snap = ""
  let mut def_mgr_id = 0
  let mut def_mgr_name = ""
  let mut def_ro_id = 0
  let mut def_ro_name = ""
  let mut due_at = "2027-03-31"
  let mut orig_frozen = 0
  try {
    if cq.step() {
      dom = col_str(cq, 0)
      orig_code = col_str(cq, 1)
      orig_title = col_str(cq, 2)
      sys_id = col_str(cq, 3)
      base_snap = col_str(cq, 4)
      def_mgr_id = col_int(cq, 5)
      def_mgr_name = col_str(cq, 6)
      def_ro_id = col_int(cq, 7)
      def_ro_name = col_str(cq, 8)
      due_at = col_str(cq, 9)
      orig_frozen = col_int(cq, 10)
    }
  } catch {
    e => {
      finish_stmt(cq)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(cq)

  let sup_cid = self.next_id("cmp-drift")
  let sup_code = "\{orig_code}-DRIFT-\{@plugin_kit.now_ms() % 10000L}"
  let now = @plugin_kit.now_iso()

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ins_c = prepare_stmt(
      self.conn,
      "INSERT INTO campaigns(id, workspace_id, domain_id, code, title, period_label, system_id, baseline_snapshot_id, scope_json, two_stage, owner_id, owner_name, default_manager_id, default_manager_name, default_resource_owner_id, default_resource_owner_name, cutoff_at, due_at, status, frozen_grant_count, parent_campaign_id, is_supplemental, abort_reason, closed_at, created_at, updated_at, row_version) VALUES(?, ?, ?, ?, ?, 'DRIFT-SUPPLEMENT', ?, ?, '{\"trigger\":\"permission_drift\"}', 1, ?, ?, ?, ?, ?, ?, ?, ?, 'running', ?, ?, 1, '', '', ?, ?, 1)",
    )
    bind_str(ins_c, 1, sup_cid)
    bind_str(ins_c, 2, actor.workspace_id)
    bind_str(ins_c, 3, dom)
    bind_str(ins_c, 4, sup_code)
    bind_str(ins_c, 5, "\{orig_title} · 漂移补充复核")
    bind_str(ins_c, 6, sys_id)
    bind_str(ins_c, 7, new_snap_id)
    bind_int(ins_c, 8, actor.userid)
    bind_str(ins_c, 9, actor.nickname)
    bind_int(ins_c, 10, def_mgr_id)
    bind_str(ins_c, 11, def_mgr_name)
    bind_int(ins_c, 12, def_ro_id)
    bind_str(ins_c, 13, def_ro_name)
    bind_str(ins_c, 14, now)
    bind_str(ins_c, 15, due_at)
    bind_int(ins_c, 16, drifts.length())
    bind_str(ins_c, 17, campaign_id)
    bind_str(ins_c, 18, now)
    bind_str(ins_c, 19, now)
    step_and_finalize(ins_c)

    for d in drifts {
      if d is Object(dm) {
        let gid = json_str(dm, "newGrantId", "")
        let kind = json_str(dm, "kind", "added")
        let did = self.next_id("drf")
        let ins_d = prepare_stmt(
          self.conn,
          "INSERT OR IGNORE INTO drift_items(id, workspace_id, domain_id, campaign_id, baseline_snapshot_id, new_snapshot_id, new_grant_id, previous_grant_id, kind, status, supplemental_campaign_id, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?, '', ?, 'supplement_created', ?, ?, ?)",
        )
        bind_str(ins_d, 1, did)
        bind_str(ins_d, 2, actor.workspace_id)
        bind_str(ins_d, 3, dom)
        bind_str(ins_d, 4, campaign_id)
        bind_str(ins_d, 5, base_snap)
        bind_str(ins_d, 6, new_snap_id)
        bind_str(ins_d, 7, gid)
        bind_str(ins_d, 8, kind)
        bind_str(ins_d, 9, sup_cid)
        bind_str(ins_d, 10, now)
        bind_str(ins_d, 11, now)
        step_and_finalize(ins_d)

        // Load grant info to create review item inside supplemental campaign
        let gq = prepare_stmt(
          self.conn,
          "SELECT sg.effective_key, sg.grant_path, sg.principal_id, sg.entitlement_id, e.risk_level, p.principal_type, p.host_user_id, p.owner_id FROM snapshot_grants sg JOIN entitlements e ON e.id = sg.entitlement_id JOIN principals p ON p.id = sg.principal_id WHERE sg.id = ?",
        )
        bind_str(gq, 1, gid)
        let has_grant = gq.step() catch { _ => false }
        if has_grant {
          let ek = col_str(gq, 0)
          let gp = col_str(gq, 1)
          let pid = col_str(gq, 2)
          let eid = col_str(gq, 3)
          let rl = col_str(gq, 4)
          let ptype = col_str(gq, 5)
          let huid = col_int(gq, 6)
          let oid = col_int(gq, 7)
          finish_stmt(gq)

          let self_blk = is_self_review(def_mgr_id, ptype, huid, oid)
          let ri_id = self.next_id("ri-drf")
          let ins_ri = prepare_stmt(
            self.conn,
            "INSERT INTO review_items(id, workspace_id, domain_id, campaign_id, grant_id, effective_key, grant_paths_json, principal_id, entitlement_id, stage, reviewer_id, reviewer_name, substitute_reviewer_id, substitute_reviewer_name, routing_status, status, final_decision, target_permission, valid_until, exception_status, exception_supplement_created, stage1_decision, stage1_decider_id, stage1_decider_name, stage1_reason, stage2_decision, stage2_decider_id, stage2_decider_name, stage2_reason, is_high_risk, created_at, updated_at, row_version) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 'supplemental', ?, ?, 0, '', ?, 'pending', '', '', '', '', 0, '', 0, '', '', '', 0, '', '', ?, ?, ?, 1)",
          )
          bind_str(ins_ri, 1, ri_id)
          bind_str(ins_ri, 2, actor.workspace_id)
          bind_str(ins_ri, 3, dom)
          bind_str(ins_ri, 4, sup_cid)
          bind_str(ins_ri, 5, gid)
          bind_str(ins_ri, 6, ek)
          bind_str(ins_ri, 7, str_array_to_json_str([gp]))
          bind_str(ins_ri, 8, pid)
          bind_str(ins_ri, 9, eid)
          bind_int(ins_ri, 10, def_mgr_id)
          bind_str(ins_ri, 11, def_mgr_name)
          bind_str(ins_ri, 12, if self_blk { "self_review_blocked" } else { "ready" })
          bind_bool(ins_ri, 13, is_high_risk(rl))
          bind_str(ins_ri, 14, now)
          bind_str(ins_ri, 15, now)
          step_and_finalize(ins_ri)
        } else {
          finish_stmt(gq)
        }
      }
    }

    self.append_audit(
      dom,
      "campaign",
      sup_cid,
      actor,
      "campaign.create_supplemental",
      "{\"parentCampaignId\":\"\{campaign_id}\",\"originalDenominator\":\{orig_frozen}}",
      "{\"supplementalCampaignId\":\"\{sup_cid}\",\"driftCount\":\{drifts.length()}}",
      "针对权限漂移生成独立补充复核，原活动分母保持不变",
      req_id,
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }

  let out : Map[String, Json] = Map([])
  out["supplementalCampaign"] = self.get_campaign(actor, sup_cid)
  out["parentCampaignId"] = Json::string(campaign_id)
  out["originalCampaignDenominator"] = Json::number(orig_frozen.to_double())
  out["driftItemCount"] = Json::number(drifts.length().to_double())
  Json::object(out)
}

///|
/// AR-05 & AR-06: Comprehensive review metrics with separate denominators for
/// Review Coverage, Revocation Completion, Drift Supplemental, Orphan/Terminated/Expiring Anomalies.
pub fn Store::get_review_metrics(
  self : Store,
  actor : AuthUser,
  campaign_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let camps = self.list_campaigns(actor)
  let mut review_den = 0
  let mut review_decided = 0
  let mut rev_den = 0
  let mut rev_verified = 0
  let mut drift_den = 0
  let mut drift_decided = 0
  let mut conflict_cnt = 0
  let mut active_camps = 0
  let mut supplemental_camps = 0

  for c in camps {
    if c is Object(cm) {
      let cid = json_str(cm, "id", "")
      if campaign_id != "" && cid != campaign_id {
        continue
      }
      let is_sup = json_bool(cm, "isSupplemental", false)
      let st = json_str(cm, "status", "")
      if st == "running" || st == "collecting_execution" || st == "verifying" {
        active_camps = active_camps + 1
      }
      if is_sup {
        supplemental_camps = supplemental_camps + 1
        drift_den = drift_den + json_int(cm, "reviewDenominator", 0)
        drift_decided = drift_decided + json_int(cm, "decidedCount", 0)
      } else {
        review_den = review_den + json_int(cm, "reviewDenominator", 0)
        review_decided = review_decided + json_int(cm, "decidedCount", 0)
      }
      rev_den = rev_den + json_int(cm, "revocationTotal", 0)
      rev_verified = rev_verified + json_int(cm, "revocationVerified", 0)
      conflict_cnt = conflict_cnt + json_int(cm, "conflictCount", 0)
    }
  }

  let anomalies = self.list_principals(actor, anomaly_only=true)
  let mut terminated_cnt = 0
  let mut orphan_cnt = 0
  let mut expiring_cnt = 0
  for a in anomalies {
    if a is Object(am) {
      let tags = json_str_array(am, "anomalyTags")
      if tags.contains("terminated_employee") {
        terminated_cnt = terminated_cnt + 1
      }
      if tags.contains("ownerless_service_account") {
        orphan_cnt = orphan_cnt + 1
      }
      if tags.contains("expiring_external") {
        expiring_cnt = expiring_cnt + 1
      }
    }
  }

  let res : Map[String, Json] = Map([])
  res["asOf"] = Json::string(@plugin_kit.now_iso())
  res["campaignId"] = Json::string(campaign_id)
  res["activeCampaignCount"] = Json::number(active_camps.to_double())
  res["supplementalCampaignCount"] = Json::number(supplemental_camps.to_double())
  res["reviewDenominator"] = Json::number(review_den.to_double())
  res["reviewDecided"] = Json::number(review_decided.to_double())
  res["reviewCoverageRate"] = Json::number(
    calc_rate_pct(review_decided, review_den),
  )
  res["revocationDenominator"] = Json::number(rev_den.to_double())
  res["revocationVerified"] = Json::number(rev_verified.to_double())
  res["revocationCompletionRate"] = Json::number(
    if rev_den == 0 { 100.0 } else { calc_rate_pct(rev_verified, rev_den) },
  )
  res["driftDenominator"] = Json::number(drift_den.to_double())
  res["driftDecided"] = Json::number(drift_decided.to_double())
  res["conflictCount"] = Json::number(conflict_cnt.to_double())
  res["terminatedAnomalyCount"] = Json::number(terminated_cnt.to_double())
  res["ownerlessAnomalyCount"] = Json::number(orphan_cnt.to_double())
  res["expiringAnomalyCount"] = Json::number(expiring_cnt.to_double())
  res["methodologyNote"] = Json::string(
    "复核覆盖率分母=原活动冻结授权项；回收完成率分母=应回收项（仅独立核验通过计分子）；漂移补充复核单独计分母，不改原报告口径。",
  )
  Json::object(res)
}

///|
pub fn Store::get_dashboard(
  self : Store,
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let metrics = self.get_review_metrics(actor)
  let systems = self.list_systems(actor)
  let campaigns = self.list_campaigns(actor)
  let pending_reviews = self.list_review_items(actor, status_filter="pending")
  let conflict_reviews = self.list_review_items(actor, conflict_only=true)
  let revocations = self.list_revocation_tasks(actor)
  let anomalies = self.list_principals(actor, anomaly_only=true)

  let m : Map[String, Json] = Map([])
  m["asOf"] = Json::string(@plugin_kit.now_iso())
  m["orgName"] = Json::string(self.get_kv("org_name", "远航贸易"))
  m["timezone"] = Json::string(self.get_kv("timezone", "Asia/Shanghai"))
  m["metrics"] = metrics
  m["systemCount"] = Json::number(systems.length().to_double())
  m["campaignCount"] = Json::number(campaigns.length().to_double())
  m["pendingReviewCount"] = Json::number(pending_reviews.length().to_double())
  m["conflictCount"] = Json::number(conflict_reviews.length().to_double())
  m["openRevocationCount"] = Json::number(
    revocations
    .filter(fn(r) {
      match r {
        Object(rm) => json_str(rm, "status", "") != "verified"
        _ => false
      }
    })
    .length()
    .to_double(),
  )
  m["anomalyCount"] = Json::number(anomalies.length().to_double())
  Json::object(m)
}

///|
/// Generic C5: Audit Events, Exports (PII masked + CSV formula-safe), Imports, Jobs, Files, Settings, Templates, Draft Delete.
pub fn Store::list_audit_events(
  self : Store,
  actor : AuthUser,
  limit~ : Int32 = 50,
) -> Array[Json] raise @plugin_kit.ApiFail {
  let out : Array[Json] = []
  let capped = if limit <= 0 || limit > 100 { 50 } else { limit }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, domain_id, entity_type, entity_id, actor_id, actor_name, action, before_json, after_json, reason, source, request_id, created_at FROM audit_events WHERE workspace_id = ? ORDER BY created_at DESC LIMIT ?",
  )
  bind_str(stmt, 1, actor.workspace_id)
  bind_int(stmt, 2, capped)
  try {
    while stmt.step() {
      let dom = col_str(stmt, 1)
      if !actor.can_access_domain(dom) {
        continue
      }
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(stmt, 0))
      m["domainId"] = Json::string(dom)
      m["entityType"] = Json::string(col_str(stmt, 2))
      m["entityId"] = Json::string(col_str(stmt, 3))
      m["actorId"] = Json::number(col_int(stmt, 4).to_double())
      m["actorName"] = Json::string(col_str(stmt, 5))
      m["action"] = Json::string(col_str(stmt, 6))
      m["beforeJson"] = Json::string(col_str(stmt, 7))
      m["afterJson"] = Json::string(col_str(stmt, 8))
      m["reason"] = Json::string(col_str(stmt, 9))
      m["source"] = Json::string(col_str(stmt, 10))
      m["requestId"] = Json::string(col_str(stmt, 11))
      m["createdAt"] = Json::string(col_str(stmt, 12))
      out.push(Json::object(m))
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_export_csv(
  self : Store,
  actor : AuthUser,
  kind : String,
  campaign_id : String,
  req_id : String,
) -> (String, String, Int32) raise @plugin_kit.ApiFail {
  let buf = StringBuilder::new()
  // UTF-8 BOM for spreadsheet compatibility
  buf.write_string("\u{FEFF}")
  let mut rows_cnt = 0
  if kind == "revocations" {
    buf.write_string(
      "task_id,campaign_code,system_code,account_masked,entitlement,risk_level,action_type,required_paths,executor,external_ticket,status,verification_result\n",
    )
    let tasks = self.list_revocation_tasks(actor, campaign_id=campaign_id)
    for t in tasks {
      if t is Object(m) {
        let acc = mask_account_id(json_str(m, "externalAccountId", ""))
        let paths = json_str_array(m, "requiredPaths").join(" | ")
        let line = [
          csv_safe_cell(json_str(m, "id", "")),
          csv_safe_cell(json_str(m, "campaignCode", "")),
          csv_safe_cell(json_str(m, "systemCode", "")),
          csv_safe_cell(acc),
          csv_safe_cell(json_str(m, "entitlementTitle", "")),
          csv_safe_cell(json_str(m, "riskLevel", "")),
          csv_safe_cell(json_str(m, "actionType", "")),
          csv_safe_cell(paths),
          csv_safe_cell(json_str(m, "executorName", "")),
          csv_safe_cell(json_str(m, "externalTicket", "")),
          csv_safe_cell(json_str(m, "status", "")),
          csv_safe_cell(json_str(m, "latestVerificationResult", "")),
        ].join(",")
        buf.write_string(line + "\n")
        rows_cnt = rows_cnt + 1
      }
    }
  } else {
    buf.write_string(
      "item_id,campaign_code,system_code,account_masked,principal_type,entitlement,risk_level,grant_paths,routing_status,status,final_decision,valid_until\n",
    )
    let items = self.list_review_items(actor, campaign_id=campaign_id)
    for it in items {
      if it is Object(m) {
        let acc = mask_account_id(json_str(m, "externalAccountId", ""))
        let paths = json_str_array(m, "grantPaths").join(" | ")
        let line = [
          csv_safe_cell(json_str(m, "id", "")),
          csv_safe_cell(json_str(m, "campaignCode", "")),
          csv_safe_cell(json_str(m, "systemCode", "")),
          csv_safe_cell(acc),
          csv_safe_cell(json_str(m, "principalType", "")),
          csv_safe_cell(json_str(m, "entitlementTitle", "")),
          csv_safe_cell(json_str(m, "riskLevel", "")),
          csv_safe_cell(paths),
          csv_safe_cell(json_str(m, "routingStatus", "")),
          csv_safe_cell(json_str(m, "status", "")),
          csv_safe_cell(json_str(m, "finalDecision", "")),
          csv_safe_cell(json_str(m, "validUntil", "")),
        ].join(",")
        buf.write_string(line + "\n")
        rows_cnt = rows_cnt + 1
      }
    }
  }
  let content = buf.to_string()
  let exp_id = self.next_id("exp")
  let now = @plugin_kit.now_iso()
  let expires_at = @plugin_kit.format_iso_sec(@plugin_kit.now_sec() + 86400L)
  let dom = if actor.domain_id == "*" { DEFAULT_DOMAIN_ID } else { actor.domain_id }
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO export_runs(id, workspace_id, domain_id, kind, status, filters_json, row_count, download_token, content_text, expires_at, created_by, created_at) VALUES(?, ?, ?, ?, 'ready', ?, ?, '', ?, ?, ?, ?)",
  )
  bind_str(ins, 1, exp_id)
  bind_str(ins, 2, actor.workspace_id)
  bind_str(ins, 3, dom)
  bind_str(ins, 4, kind)
  bind_str(ins, 5, "{\"campaignId\":\"\{campaign_id}\"}")
  bind_int(ins, 6, rows_cnt)
  bind_str(ins, 7, content)
  bind_str(ins, 8, expires_at)
  bind_int(ins, 9, actor.userid)
  bind_str(ins, 10, now)
  step_and_finalize(ins)

  self.append_audit(
    dom,
    "export_run",
    exp_id,
    actor,
    "export.create",
    "{}",
    "{\"kind\":\"\{kind}\",\"rowCount\":\{rows_cnt},\"masked\":true}",
    "导出脱敏合规清单",
    req_id,
  )
  (exp_id, content, rows_cnt)
}

///|
pub fn Store::preview_generic_import(
  self : Store,
  actor : AuthUser,
  body : Map[String, Json],
) -> Json raise @plugin_kit.ApiFail {
  let kind = json_str(body, "kind", "snapshot").trim().to_owned()
  let system_id = json_str_opt(body, "systemId", "system_id", "sys-erp-demo")
    .trim()
    .to_owned()
  let dom = match self.get_system_domain(system_id) {
    Some(d) if actor.can_access_domain(d) => d
    _ => raise @plugin_kit.NotFound("目标系统不存在或无访问权限")
  }
  let (valid, errors) = parse_snapshot_grants_input(body)
  let imp_id = self.next_id("imp")
  let now = @plugin_kit.now_iso()
  let src_key = json_str_opt(body, "externalKey", "sourceKey", "IMP-\{@plugin_kit.now_ms()}")
  let summary_obj : Map[String, Json] = Map([])
  summary_obj["systemId"] = Json::string(system_id)
  summary_obj["externalKey"] = Json::string(src_key)
  summary_obj["isComplete"] = Json::boolean(
    json_bool_opt(body, "isComplete", "is_complete", true),
  )
  summary_obj["coverageManifest"] = Json::string(
    json_str_opt(body, "coverageManifest", "coverage_manifest", "full_system"),
  )

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO import_runs(id, workspace_id, domain_id, kind, source_key, status, total_rows, valid_rows, error_rows, summary_json, created_by, created_at, updated_at) VALUES(?, ?, ?, ?, ?, 'previewed', ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(ins, 1, imp_id)
    bind_str(ins, 2, actor.workspace_id)
    bind_str(ins, 3, dom)
    bind_str(ins, 4, kind)
    bind_str(ins, 5, src_key)
    bind_int(ins, 6, valid.length() + errors.length())
    bind_int(ins, 7, valid.length())
    bind_int(ins, 8, errors.length())
    bind_str(ins, 9, Json::object(summary_obj).stringify())
    bind_int(ins, 10, actor.userid)
    bind_str(ins, 11, now)
    bind_str(ins, 12, now)
    step_and_finalize(ins)

    for g in valid {
      let rid = self.next_id("impr")
      let pm : Map[String, Json] = Map([])
      pm["sourceKey"] = Json::string(g.source_key)
      pm["externalAccountId"] = Json::string(g.external_account_id)
      pm["displayName"] = Json::string(g.display_name)
      pm["principalType"] = Json::string(g.principal_type)
      pm["hostUserId"] = Json::number(g.host_user_id.to_double())
      pm["ownerId"] = Json::number(g.owner_id.to_double())
      pm["ownerName"] = Json::string(g.owner_name)
      pm["department"] = Json::string(g.department)
      pm["employmentStatus"] = Json::string(g.employment_status)
      pm["accountExpiresAt"] = Json::string(g.account_expires_at)
      pm["resourceKey"] = Json::string(g.resource_key)
      pm["permissionKey"] = Json::string(g.permission_key)
      pm["entitlementTitle"] = Json::string(g.entitlement_title)
      pm["riskLevel"] = Json::string(g.risk_level)
      pm["grantPath"] = Json::string(g.grant_path)
      pm["lastActiveAt"] = Json::string(g.last_active_at)
      pm["validUntil"] = Json::string(g.valid_until)
      let ir = prepare_stmt(
        self.conn,
        "INSERT INTO import_rows(id, import_id, row_no, source_key, status, error_message, payload_json) VALUES(?, ?, ?, ?, 'valid', '', ?)",
      )
      bind_str(ir, 1, rid)
      bind_str(ir, 2, imp_id)
      bind_int(ir, 3, g.row_no)
      bind_str(ir, 4, g.source_key)
      bind_str(ir, 5, Json::object(pm).stringify())
      step_and_finalize(ir)
    }

    for err in errors {
      if err is Object(em) {
        let rid = self.next_id("impr")
        let ir = prepare_stmt(
          self.conn,
          "INSERT INTO import_rows(id, import_id, row_no, source_key, status, error_message, payload_json) VALUES(?, ?, ?, ?, 'error', ?, '{}')",
        )
        bind_str(ir, 1, rid)
        bind_str(ir, 2, imp_id)
        bind_int(ir, 3, json_int(em, "rowNo", 0))
        bind_str(ir, 4, json_str(em, "sourceKey", ""))
        bind_str(ir, 5, json_str(em, "error", ""))
        step_and_finalize(ir)
      }
    }
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.get_import_run(actor, imp_id)
}

///|
pub fn Store::get_import_run(
  self : Store,
  actor : AuthUser,
  imp_id : String,
) -> Json raise @plugin_kit.ApiFail {
  let q = prepare_stmt(
    self.conn,
    "SELECT id, domain_id, kind, source_key, status, total_rows, valid_rows, error_rows, summary_json, created_by, created_at, updated_at FROM import_runs WHERE id = ? AND workspace_id = ?",
  )
  bind_str(q, 1, imp_id)
  bind_str(q, 2, actor.workspace_id)
  let m : Map[String, Json] = Map([])
  let mut found = false
  try {
    if q.step() {
      let dom = col_str(q, 1)
      if actor.can_access_domain(dom) {
        found = true
        m["id"] = Json::string(col_str(q, 0))
        m["domainId"] = Json::string(dom)
        m["kind"] = Json::string(col_str(q, 2))
        m["sourceKey"] = Json::string(col_str(q, 3))
        m["status"] = Json::string(col_str(q, 4))
        m["totalRows"] = Json::number(col_int(q, 5).to_double())
        m["validRows"] = Json::number(col_int(q, 6).to_double())
        m["errorRows"] = Json::number(col_int(q, 7).to_double())
        m["summaryJson"] = Json::string(col_str(q, 8))
        m["createdBy"] = Json::number(col_int(q, 9).to_double())
        m["createdAt"] = Json::string(col_str(q, 10))
        m["updatedAt"] = Json::string(col_str(q, 11))
      }
    }
  } catch {
    e => {
      finish_stmt(q)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(q)
  if !found {
    raise @plugin_kit.NotFound("导入批次不存在或无访问权限")
  }
  let rows : Array[Json] = []
  let rq = prepare_stmt(
    self.conn,
    "SELECT row_no, source_key, status, error_message FROM import_rows WHERE import_id = ? ORDER BY row_no ASC LIMIT 200",
  )
  bind_str(rq, 1, imp_id)
  try {
    while rq.step() {
      let rm : Map[String, Json] = Map([])
      rm["rowNo"] = Json::number(col_int(rq, 0).to_double())
      rm["sourceKey"] = Json::string(col_str(rq, 1))
      rm["status"] = Json::string(col_str(rq, 2))
      rm["errorMessage"] = Json::string(col_str(rq, 3))
      rows.push(Json::object(rm))
    }
  } catch {
    _ => ()
  }
  finish_stmt(rq)
  m["rows"] = Json::array(rows)
  Json::object(m)
}

///|
pub fn Store::commit_generic_import(
  self : Store,
  actor : AuthUser,
  imp_id : String,
  req_id : String,
) -> Json raise @plugin_kit.ApiFail {
  let run = self.get_import_run(actor, imp_id)
  let (st, err_rows, summary_raw) = match run {
    Object(m) =>
      (
        json_str(m, "status", ""),
        json_int(m, "errorRows", 0),
        json_str(m, "summaryJson", "{}"),
      )
    _ => ("", 0, "{}")
  }
  if st != "previewed" {
    raise @plugin_kit.Conflict("IMPORT_ALREADY_PROCESSED", "导入批次状态为 \{st}，不可重复提交")
  }
  if err_rows > 0 {
    raise @plugin_kit.BadRequest(
      "IMPORT_HAS_BAD_ROWS",
      "导入批次包含 \{err_rows} 条错误行，禁止落库",
    )
  }
  let sum_map = match (@json.parse(summary_raw) catch { _ => Json::object(Map([])) }) {
    Object(m) => m
    _ => Map([])
  }
  let grants : Array[Json] = []
  let rq = prepare_stmt(
    self.conn,
    "SELECT payload_json FROM import_rows WHERE import_id = ? AND status = 'valid' ORDER BY row_no ASC",
  )
  bind_str(rq, 1, imp_id)
  try {
    while rq.step() {
      let pj = @json.parse(col_str(rq, 0)) catch { _ => continue }
      grants.push(pj)
    }
  } catch {
    _ => ()
  }
  finish_stmt(rq)
  sum_map["grants"] = Json::array(grants)
  let snap = self.commit_snapshot(actor, sum_map, req_id)

  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE import_runs SET status = 'committed', updated_at = ? WHERE id = ?",
  )
  bind_str(upd, 1, now)
  bind_str(upd, 2, imp_id)
  step_and_finalize(upd)

  let out : Map[String, Json] = Map([])
  out["importId"] = Json::string(imp_id)
  out["status"] = Json::string("committed")
  out["snapshot"] = snap
  Json::object(out)
}

///|
pub fn Store::get_job(
  self : Store,
  actor : AuthUser,
  job_id : String,
) -> Json raise @plugin_kit.ApiFail {
  let q = prepare_stmt(
    self.conn,
    "SELECT id, domain_id, kind, status, result_json, error_message, attempts, created_at, updated_at FROM jobs WHERE id = ? AND workspace_id = ?",
  )
  bind_str(q, 1, job_id)
  bind_str(q, 2, actor.workspace_id)
  let m : Map[String, Json] = Map([])
  let mut found = false
  try {
    if q.step() {
      let dom = col_str(q, 1)
      if actor.can_access_domain(dom) {
        found = true
        m["id"] = Json::string(col_str(q, 0))
        m["domainId"] = Json::string(dom)
        m["kind"] = Json::string(col_str(q, 2))
        m["status"] = Json::string(col_str(q, 3))
        m["resultJson"] = Json::string(col_str(q, 4))
        m["errorMessage"] = Json::string(col_str(q, 5))
        m["attempts"] = Json::number(col_int(q, 6).to_double())
        m["createdAt"] = Json::string(col_str(q, 7))
        m["updatedAt"] = Json::string(col_str(q, 8))
      }
    }
  } catch {
    e => {
      finish_stmt(q)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(q)
  if !found {
    raise @plugin_kit.NotFound("任务不存在或无访问权限")
  }
  Json::object(m)
}

///|
pub fn Store::workspace_files_used_bytes(self : Store) -> Int64 {
  scalar_i64(
    self.conn,
    "SELECT COALESCE(SUM(size_bytes), 0) FROM files WHERE workspace_id = 'ws-yuanhang'",
  ) catch {
    _ => 0L
  }
}

///|
pub fn Store::record_uploaded_file(
  self : Store,
  actor : AuthUser,
  storage_key : String,
  original_name : String,
  mime_type : String,
  size_bytes : Int64,
  sha256 : String,
  req_id : String,
) -> Json raise @plugin_kit.ApiFail {
  let id = self.next_id("fil")
  let now = @plugin_kit.now_iso()
  let dom = if actor.domain_id == "*" { DEFAULT_DOMAIN_ID } else { actor.domain_id }
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO files(id, workspace_id, domain_id, storage_key, original_name, mime_type, size_bytes, sha256, uploaded_by, uploaded_by_name, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(ins, 1, id)
  bind_str(ins, 2, actor.workspace_id)
  bind_str(ins, 3, dom)
  bind_str(ins, 4, storage_key)
  bind_str(ins, 5, original_name)
  bind_str(ins, 6, mime_type)
  bind_i64(ins, 7, size_bytes)
  bind_str(ins, 8, sha256)
  bind_int(ins, 9, actor.userid)
  bind_str(ins, 10, actor.nickname)
  bind_str(ins, 11, now)
  step_and_finalize(ins)

  self.append_audit(
    dom,
    "file",
    id,
    actor,
    "file.upload",
    "{}",
    "{\"originalName\":\"\{original_name}\",\"sizeBytes\":\{size_bytes}}",
    "上传权限核验证据附件",
    req_id,
  )
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(id)
  m["originalName"] = Json::string(original_name)
  m["mimeType"] = Json::string(mime_type)
  m["sizeBytes"] = Json::number(size_bytes.to_double())
  m["sha256"] = Json::string(sha256)
  m["createdAt"] = Json::string(now)
  Json::object(m)
}

///|
pub fn Store::get_file_meta(
  self : Store,
  actor : AuthUser,
  file_id : String,
) -> (String, String, String) raise @plugin_kit.ApiFail {
  let q = prepare_stmt(
    self.conn,
    "SELECT domain_id, storage_key, original_name, mime_type FROM files WHERE id = ? AND workspace_id = ?",
  )
  bind_str(q, 1, file_id)
  bind_str(q, 2, actor.workspace_id)
  let mut dom = ""
  let mut skey = ""
  let mut oname = ""
  let mut mime = ""
  try {
    if q.step() {
      dom = col_str(q, 0)
      skey = col_str(q, 1)
      oname = col_str(q, 2)
      mime = col_str(q, 3)
    }
  } catch {
    e => {
      finish_stmt(q)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(q)
  if dom == "" || !actor.can_access_domain(dom) {
    raise @plugin_kit.NotFound("附件不存在或无权下载")
  }
  (skey, oname, mime)
}

///|
pub fn Store::get_settings(
  self : Store,
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  if !(actor.is_admin || actor.is_campaign_owner || actor.is_auditor) {
    raise @plugin_kit.Forbidden("无权读取权限复核系统配置")
  }
  let used = self.workspace_files_used_bytes()
  let m : Map[String, Json] = Map([])
  m["orgName"] = Json::string(self.get_kv("org_name", "远航贸易"))
  m["timezone"] = Json::string(self.get_kv("timezone", "Asia/Shanghai"))
  m["expiringWindowDays"] = Json::number(
    (@string.parse_int(self.get_kv("expiring_window_days", "45")) catch {
      _ => 45
    }).to_double(),
  )
  m["requireTwoStageHighRisk"] = Json::boolean(
    self.get_kv("require_two_stage_high_risk", "true") == "true",
  )
  m["requireEvidenceHighRisk"] = Json::boolean(
    self.get_kv("require_evidence_high_risk", "true") == "true",
  )
  m["maskPiiForAuditor"] = Json::boolean(
    self.get_kv("mask_pii_for_auditor", "true") == "true",
  )
  m["storageUsedBytes"] = Json::number(used.to_double())
  m["storageQuotaBytes"] = Json::number(MAX_WORKSPACE_QUOTA_BYTES.to_double())
  m["storageWarning"] = Json::boolean(
    used * 100L >= MAX_WORKSPACE_QUOTA_BYTES * 80L,
  )
  m["roleBindings"] = Json::array(
    self.list_role_bindings().map(fn(r) { r.to_json() }),
  )
  Json::object(m)
}

///|
pub fn Store::update_settings(
  self : Store,
  actor : AuthUser,
  body : Map[String, Json],
  req_id : String,
) -> Json raise @plugin_kit.ApiFail {
  if !actor.is_admin {
    raise @plugin_kit.Forbidden("仅系统管理员可修改配置与角色绑定")
  }
  if body.get("orgName") is Some(String(s)) && s.trim().to_owned() != "" {
    self.set_kv("org_name", s.trim().to_owned())
  }
  if body.get("timezone") is Some(String(s)) && s.trim().to_owned() != "" {
    self.set_kv("timezone", s.trim().to_owned())
  }
  if body.get("expiringWindowDays") is Some(Number(n, ..)) {
    self.set_kv("expiring_window_days", n.to_int().to_string())
  }
  if body.get("requireTwoStageHighRisk") is Some(True) {
    self.set_kv("require_two_stage_high_risk", "true")
  } else if body.get("requireTwoStageHighRisk") is Some(False) {
    self.set_kv("require_two_stage_high_risk", "false")
  }
  if body.get("requireEvidenceHighRisk") is Some(True) {
    self.set_kv("require_evidence_high_risk", "true")
  } else if body.get("requireEvidenceHighRisk") is Some(False) {
    self.set_kv("require_evidence_high_risk", "false")
  }
  if body.get("roleBinding") is Some(Object(rb)) {
    let uid = json_int(rb, "userid", 0)
    let nick = json_str(rb, "nickname", "成员#\{uid}")
    let role = json_str(rb, "role", "")
    let dom = json_str(rb, "domainId", DEFAULT_DOMAIN_ID)
    let active = json_bool(rb, "active", true)
    if uid > 0 && role != "" {
      let _ = self.upsert_role_binding(dom, uid, nick, role, active)
    }
  }
  self.append_audit(
    DEFAULT_DOMAIN_ID,
    "settings",
    "workspace",
    actor,
    "settings.update",
    "{}",
    Json::object(body).stringify(),
    "更新工作台配置",
    req_id,
  )
  self.get_settings(actor)
}

///|
pub fn Store::list_templates(
  self : Store,
  actor : AuthUser,
) -> Array[Json] raise @plugin_kit.ApiFail {
  let out : Array[Json] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT t.id, t.code, t.name, t.kind, t.created_at, t.updated_at, COALESCE((SELECT MAX(v.version_no) FROM access_template_versions v WHERE v.template_id = t.id), 0) FROM access_templates t WHERE t.workspace_id = ? ORDER BY t.code ASC",
  )
  bind_str(stmt, 1, actor.workspace_id)
  try {
    while stmt.step() {
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(stmt, 0))
      m["code"] = Json::string(col_str(stmt, 1))
      m["name"] = Json::string(col_str(stmt, 2))
      m["kind"] = Json::string(col_str(stmt, 3))
      m["createdAt"] = Json::string(col_str(stmt, 4))
      m["updatedAt"] = Json::string(col_str(stmt, 5))
      m["latestVersion"] = Json::number(col_int(stmt, 6).to_double())
      out.push(Json::object(m))
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_template(
  self : Store,
  actor : AuthUser,
  body : Map[String, Json],
  req_id : String,
) -> Json raise @plugin_kit.ApiFail {
  if !actor.is_admin {
    raise @plugin_kit.Forbidden("仅系统管理员可创建模板")
  }
  let code = json_str(body, "code", "").trim().to_owned()
  let name = json_str(body, "name", "").trim().to_owned()
  let kind = json_str(body, "kind", "snapshot_csv").trim().to_owned()
  let content_json = json_str_opt(body, "contentJson", "content_json", "{}")
  if code == "" || name == "" {
    raise @plugin_kit.BadRequest("TEMPLATE_FIELDS_REQUIRED", "模板 code 与 name 必填")
  }
  let tid = self.next_id("tpl")
  let vid = self.next_id("tplv")
  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO access_templates(id, workspace_id, domain_id, code, name, kind, created_at, updated_at) VALUES(?, ?, '*', ?, ?, ?, ?, ?)",
    )
    bind_str(ins, 1, tid)
    bind_str(ins, 2, actor.workspace_id)
    bind_str(ins, 3, code)
    bind_str(ins, 4, name)
    bind_str(ins, 5, kind)
    bind_str(ins, 6, now)
    bind_str(ins, 7, now)
    step_and_finalize(ins)

    let iv = prepare_stmt(
      self.conn,
      "INSERT INTO access_template_versions(id, template_id, version_no, content_json, created_by, created_at) VALUES(?, ?, 1, ?, ?, ?)",
    )
    bind_str(iv, 1, vid)
    bind_str(iv, 2, tid)
    bind_str(iv, 3, content_json)
    bind_int(iv, 4, actor.userid)
    bind_str(iv, 5, now)
    step_and_finalize(iv)

    self.append_audit(
      DEFAULT_DOMAIN_ID,
      "template",
      tid,
      actor,
      "template.create",
      "{}",
      "{\"code\":\"\{code}\",\"versionNo\":1}",
      "创建模板",
      req_id,
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(tid)
  m["code"] = Json::string(code)
  m["name"] = Json::string(name)
  m["kind"] = Json::string(kind)
  m["latestVersion"] = Json::number(1.0)
  Json::object(m)
}

///|
pub fn Store::create_template_version(
  self : Store,
  actor : AuthUser,
  template_id : String,
  content_json : String,
  req_id : String,
) -> Json raise @plugin_kit.ApiFail {
  if !actor.is_admin {
    raise @plugin_kit.Forbidden("仅系统管理员可发布模板新版本")
  }
  let q = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(version_no), 0) FROM access_template_versions WHERE template_id = ?",
  )
  bind_str(q, 1, template_id)
  let mut cur = 0
  try {
    if q.step() {
      cur = col_int(q, 0)
    }
  } catch {
    _ => ()
  }
  finish_stmt(q)
  if cur <= 0 {
    raise @plugin_kit.NotFound("模板不存在")
  }
  let next_v = cur + 1
  let vid = self.next_id("tplv")
  let now = @plugin_kit.now_iso()
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO access_template_versions(id, template_id, version_no, content_json, created_by, created_at) VALUES(?, ?, ?, ?, ?, ?)",
  )
  bind_str(ins, 1, vid)
  bind_str(ins, 2, template_id)
  bind_int(ins, 3, next_v)
  bind_str(ins, 4, content_json)
  bind_int(ins, 5, actor.userid)
  bind_str(ins, 6, now)
  step_and_finalize(ins)

  self.append_audit(
    DEFAULT_DOMAIN_ID,
    "template",
    template_id,
    actor,
    "template.new_version",
    "{}",
    "{\"versionNo\":\{next_v}}",
    "发布模板新版本",
    req_id,
  )
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(vid)
  m["templateId"] = Json::string(template_id)
  m["versionNo"] = Json::number(next_v.to_double())
  Json::object(m)
}

///|
/// C5: Delete unreferenced draft ONLY (whitelisted kind: campaign_draft | system_draft).
pub fn Store::delete_draft(
  self : Store,
  actor : AuthUser,
  kind : String,
  id : String,
  req_id : String,
) -> Json raise @plugin_kit.ApiFail {
  if !(actor.is_admin || actor.is_campaign_owner) {
    raise @plugin_kit.Forbidden("无权删除草稿")
  }
  if kind == "campaign_draft" {
    let q = prepare_stmt(
      self.conn,
      "SELECT domain_id, status FROM campaigns WHERE id = ? AND workspace_id = ?",
    )
    bind_str(q, 1, id)
    bind_str(q, 2, actor.workspace_id)
    let mut dom = ""
    let mut st = ""
    try {
      if q.step() {
        dom = col_str(q, 0)
        st = col_str(q, 1)
      }
    } catch {
      _ => ()
    }
    finish_stmt(q)
    if dom == "" || !actor.can_access_domain(dom) {
      raise @plugin_kit.NotFound("草稿不存在或无访问权限")
    }
    if st != "draft" {
      raise @plugin_kit.Conflict("NOT_A_DRAFT", "仅未启动的 draft 复核活动草稿可删除")
    }
    let del = prepare_stmt(self.conn, "DELETE FROM campaigns WHERE id = ? AND status = 'draft'")
    bind_str(del, 1, id)
    step_and_finalize(del)
    self.append_audit(
      dom,
      "campaign",
      id,
      actor,
      "draft.delete",
      "{\"kind\":\"campaign_draft\"}",
      "{}",
      "删除未引用的复核活动草稿",
      req_id,
    )
    let m : Map[String, Json] = Map([])
    m["deleted"] = Json::boolean(true)
    m["kind"] = Json::string(kind)
    m["id"] = Json::string(id)
    return Json::object(m)
  } else if kind == "system_draft" {
    let q = prepare_stmt(
      self.conn,
      "SELECT domain_id, status FROM review_systems WHERE id = ? AND workspace_id = ?",
    )
    bind_str(q, 1, id)
    bind_str(q, 2, actor.workspace_id)
    let mut dom = ""
    let mut st = ""
    try {
      if q.step() {
        dom = col_str(q, 0)
        st = col_str(q, 1)
      }
    } catch {
      _ => ()
    }
    finish_stmt(q)
    if dom == "" || !actor.can_access_domain(dom) {
      raise @plugin_kit.NotFound("草稿不存在或无访问权限")
    }
    if st != "draft" {
      raise @plugin_kit.Conflict("NOT_A_DRAFT", "仅 draft 状态且无快照引用的系统可删除")
    }
    let ref_q = prepare_stmt(
      self.conn,
      "SELECT COUNT(*) FROM snapshots WHERE system_id = ?",
    )
    bind_str(ref_q, 1, id)
    let mut refs = 0
    let has_ref = ref_q.step() catch { _ => false }
    if has_ref {
      refs = col_int(ref_q, 0)
    }
    finish_stmt(ref_q)
    if refs > 0 {
      raise @plugin_kit.Conflict("DRAFT_REFERENCED", "该系统已被快照引用，不可删除")
    }
    let del = prepare_stmt(
      self.conn,
      "DELETE FROM review_systems WHERE id = ? AND status = 'draft'",
    )
    bind_str(del, 1, id)
    step_and_finalize(del)
    self.append_audit(
      dom,
      "review_system",
      id,
      actor,
      "draft.delete",
      "{\"kind\":\"system_draft\"}",
      "{}",
      "删除未引用的系统草稿",
      req_id,
    )
    let m : Map[String, Json] = Map([])
    m["deleted"] = Json::boolean(true)
    m["kind"] = Json::string(kind)
    m["id"] = Json::string(id)
    return Json::object(m)
  }
  raise @plugin_kit.BadRequest(
    "INVALID_DRAFT_KIND",
    "仅支持删除白名单草稿类型: campaign_draft / system_draft",
  )
}
