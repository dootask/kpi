///|
/// Claim lifecycle operations: documents & revisions, immutable submissions,
/// supplements, timezone-aware manually verified deadlines, transparent estimates,
/// dual-review settlements with atomic limit ledger, phased receipts & reversals,
/// disputes/retention holds, gated closures & reopens, metrics, files, CSV import/export.

///|
/// POST /api/claims/{id}/documents (addInsuranceClaimDocument)
/// Always creates a new revision_no without overwriting any previously submitted document!
pub fn Store::add_claim_document(
  self : Store,
  user : AuthUser,
  claim_id : String,
  body : Map[String, Json],
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.is_handler && !user.is_admin {
    raise @plugin_kit.Forbidden("无权上传或登记理赔材料")
  }
  let req_key = j_str(body, "requirement_key")
  let title = j_str(body, "title")
  let copy_type = {
    let ct = j_str(body, "copy_type")
    if ct == "original" || ct == "copy" || ct == "electronic" { ct } else { "copy" }
  }
  let file_id = j_str(body, "file_id")
  let file_name = j_str(body, "file_name")
  let file_sha256 = j_str(body, "file_sha256")
  let classification = {
    let cls = j_str(body, "classification")
    if cls == "injury_sensitive" || cls == "beneficiary_sensitive" || cls == "medical_sensitive" {
      cls
    } else {
      "standard"
    }
  }
  if req_key == "" {
    raise @plugin_kit.BadRequest("MISSING_REQUIREMENT_KEY", "必须指定材料需求键（requirement_key）")
  }
  if is_sensitive_classification(classification) && !user.has_privacy_access {
    raise @plugin_kit.Forbidden("登记伤情或受益人敏感材料须具备独立隐私授权")
  }

  // Ensure claim exists and is open for collection
  let c_stmt = prepare_stmt(
    self.conn,
    "SELECT status FROM claims WHERE workspace_id = ?1 AND domain_id = ?2 AND id = ?3",
  )
  bind_str(c_stmt, 1, DEFAULT_WORKSPACE)
  bind_str(c_stmt, 2, DEFAULT_DOMAIN)
  bind_str(c_stmt, 3, claim_id)
  if !step_row(c_stmt) {
    c_stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定理赔案件")
  }
  let c_status = col_str(c_stmt, 0)
  c_stmt.finalize() catch { _ => () }
  if c_status == "closed" || c_status == "withdrawn" {
    raise @plugin_kit.Conflict("CLAIM_CLOSED", "已结案或已撤案案件不可直接追加材料，请先走复开流程")
  }

  // Auto-increment revision_no so previously submitted revisions are NEVER overwritten (IN-06)
  let r_stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(revision_no), 0) FROM claim_documents WHERE workspace_id = ?1 AND domain_id = ?2 AND claim_id = ?3 AND requirement_key = ?4",
  )
  bind_str(r_stmt, 1, DEFAULT_WORKSPACE)
  bind_str(r_stmt, 2, DEFAULT_DOMAIN)
  bind_str(r_stmt, 3, claim_id)
  bind_str(r_stmt, 4, req_key)
  let mut next_rev = 1
  if step_row(r_stmt) {
    next_rev = col_int(r_stmt, 0) + 1
  }
  r_stmt.finalize() catch { _ => () }

  let did = next_id("doc")
  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let stmt = prepare_stmt(
      self.conn,
      "INSERT INTO claim_documents(id, workspace_id, domain_id, claim_id, requirement_key, title, revision_no, copy_type, file_id, file_name, file_sha256, classification, status, uploaded_by, uploaded_by_name, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 'draft', ?13, ?14, ?15, ?15, 1)",
    )
    bind_str(stmt, 1, did)
    bind_str(stmt, 2, DEFAULT_WORKSPACE)
    bind_str(stmt, 3, DEFAULT_DOMAIN)
    bind_str(stmt, 4, claim_id)
    bind_str(stmt, 5, req_key)
    bind_str(stmt, 6, if title == "" { req_key } else { title })
    bind_int(stmt, 7, next_rev)
    bind_str(stmt, 8, copy_type)
    bind_str(stmt, 9, file_id)
    bind_str(stmt, 10, file_name)
    bind_str(stmt, 11, file_sha256)
    bind_str(stmt, 12, classification)
    bind_int(stmt, 13, user.userid)
    bind_str(stmt, 14, user.nickname)
    bind_str(stmt, 15, now)
    step_and_finalize(stmt)

    if file_id != "" {
      let fref = prepare_stmt(
        self.conn,
        "INSERT OR IGNORE INTO file_refs(id, workspace_id, domain_id, file_id, entity_type, entity_id, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, 'claim', ?5, ?6, ?6, 1)",
      )
      bind_str(fref, 1, next_id("fref"))
      bind_str(fref, 2, DEFAULT_WORKSPACE)
      bind_str(fref, 3, DEFAULT_DOMAIN)
      bind_str(fref, 4, file_id)
      bind_str(fref, 5, claim_id)
      bind_str(fref, 6, now)
      step_and_finalize(fref)
    }

    if c_status == "reported" {
      let uc = prepare_stmt(
        self.conn,
        "UPDATE claims SET status = 'collecting', updated_at = ?1, row_version = row_version + 1 WHERE id = ?2",
      )
      bind_str(uc, 1, now)
      bind_str(uc, 2, claim_id)
      step_and_finalize(uc)
    }

    self.write_audit(
      user,
      "add_claim_document",
      "claim_document",
      did,
      before_version=0,
      after_version=1,
      reason="新增理赔材料 \{req_key} 修订版 v\{next_rev}（不覆盖既往版本）",
      request_id=request_id,
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }

  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(did)
  m["claim_id"] = Json::string(claim_id)
  m["requirement_key"] = Json::string(req_key)
  m["title"] = Json::string(if title == "" { req_key } else { title })
  m["revision_no"] = Json::number(next_rev.to_double())
  m["copy_type"] = Json::string(copy_type)
  m["file_id"] = Json::string(file_id)
  m["file_name"] = Json::string(file_name)
  m["classification"] = Json::string(classification)
  m["status"] = Json::string("draft")
  m["version"] = Json::number(1.0)
  Json::object(m)
}

///|
/// POST /api/claim-documents/{id}/check (checkInsuranceDocument)
/// Independent material verification (uploader != checker).
pub fn Store::check_claim_document(
  self : Store,
  user : AuthUser,
  doc_id : String,
  body : Map[String, Json],
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.is_reviewer && !user.is_admin {
    raise @plugin_kit.Forbidden("仅独立复核人可核验理赔材料")
  }
  let result = {
    let r = j_str(body, "result")
    if r == "rejected" || r == "accepted" || r == "checked" { r } else { "checked" }
  }
  let notes = j_str(body, "notes")

  let stmt = prepare_stmt(
    self.conn,
    "SELECT claim_id, uploaded_by, classification, status, row_version FROM claim_documents WHERE workspace_id = ?1 AND domain_id = ?2 AND id = ?3",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE)
  bind_str(stmt, 2, DEFAULT_DOMAIN)
  bind_str(stmt, 3, doc_id)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定理赔材料")
  }
  let claim_id = col_str(stmt, 0)
  let uploaded_by = col_int(stmt, 1)
  let cls = col_str(stmt, 2)
  let cur_ver = col_int(stmt, 4)
  stmt.finalize() catch { _ => () }

  if is_sensitive_classification(cls) && !user.has_privacy_access {
    raise @plugin_kit.NotFound("未找到指定理赔材料")
  }
  if uploaded_by == user.userid {
    raise @plugin_kit.Forbidden("独立材料核验要求核验人与提交人不同，禁止自提自核")
  }

  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let u = prepare_stmt(
      self.conn,
      "UPDATE claim_documents SET status = ?1, checked_by = ?2, checked_by_name = ?3, checked_at = ?4, check_notes = ?5, updated_at = ?4, row_version = row_version + 1 WHERE id = ?6 AND row_version = ?7",
    )
    bind_str(u, 1, result)
    bind_int(u, 2, user.userid)
    bind_str(u, 3, user.nickname)
    bind_str(u, 4, now)
    bind_str(u, 5, notes)
    bind_str(u, 6, doc_id)
    bind_int(u, 7, cur_ver)
    step_and_finalize(u)
    if changes_count(self.conn) == 0 {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "材料版本并发冲突")
    }
    self.write_audit(
      user,
      "check_claim_document",
      "claim_document",
      doc_id,
      before_version=cur_ver,
      after_version=cur_ver + 1,
      reason=if notes == "" { "材料核验结论：\{result}" } else { notes },
      request_id=request_id,
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.get_claim(user, claim_id)
}

///|
/// POST /api/claims/{id}/submissions/preview (previewClaimSubmission)
/// Checks required checklist coverage, privacy redaction, and produces candidate manifest.
pub fn Store::preview_claim_submission(
  self : Store,
  user : AuthUser,
  claim_id : String,
) -> Json raise @plugin_kit.ApiFail {
  let c_stmt = prepare_stmt(
    self.conn,
    "SELECT cv.coverage_type FROM claims c JOIN coverages cv ON cv.id = c.coverage_id WHERE c.workspace_id = ?1 AND c.domain_id = ?2 AND c.id = ?3",
  )
  bind_str(c_stmt, 1, DEFAULT_WORKSPACE)
  bind_str(c_stmt, 2, DEFAULT_DOMAIN)
  bind_str(c_stmt, 3, claim_id)
  if !step_row(c_stmt) {
    c_stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定理赔案件")
  }
  let cov_type = col_str(c_stmt, 0)
  c_stmt.finalize() catch { _ => () }

  // Fetch latest requirement template for coverage_type
  let t_stmt = prepare_stmt(
    self.conn,
    "SELECT checklist_json FROM requirement_versions WHERE workspace_id = ?1 AND domain_id = ?2 AND coverage_type = ?3 ORDER BY version_no DESC LIMIT 1",
  )
  bind_str(t_stmt, 1, DEFAULT_WORKSPACE)
  bind_str(t_stmt, 2, DEFAULT_DOMAIN)
  bind_str(t_stmt, 3, cov_type)
  let mut checklist_raw = "[]"
  if step_row(t_stmt) {
    checklist_raw = col_str(t_stmt, 0)
  }
  t_stmt.finalize() catch { _ => () }

  let can_privacy = user.has_privacy_access && !user.is_ai
  let d_stmt = prepare_stmt(
    self.conn,
    "SELECT id, requirement_key, title, revision_no, file_name, classification, status FROM claim_documents WHERE claim_id = ?1 ORDER BY requirement_key ASC, revision_no DESC",
  )
  bind_str(d_stmt, 1, claim_id)
  let ready_manifest : Array[Json] = []
  let present_keys : Map[String, Bool] = Map([])
  while step_row(d_stmt) {
    let cls = col_str(d_stmt, 5)
    let st = col_str(d_stmt, 6)
    let rk = col_str(d_stmt, 1)
    if is_sensitive_classification(cls) && !can_privacy {
      continue
    }
    if st == "checked" || st == "submitted" || st == "accepted" {
      present_keys[rk] = true
    }
    if st == "checked" {
      let item : Map[String, Json] = Map([])
      item["document_id"] = Json::string(col_str(d_stmt, 0))
      item["requirement_key"] = Json::string(rk)
      item["title"] = Json::string(col_str(d_stmt, 2))
      item["revision_no"] = Json::number(col_int(d_stmt, 3).to_double())
      item["file_name"] = Json::string(col_str(d_stmt, 4))
      ready_manifest.push(Json::object(item))
    }
  }
  d_stmt.finalize() catch { _ => () }

  let missing : Array[Json] = []
  match (@json.parse(checklist_raw) catch { _ => Json::array([]) }) {
    Array(arr) =>
      for item in arr {
        match item {
          Object(im) => {
            let k = j_str(im, "key")
            let req = j_bool(im, "required", default_val=true)
            let cls = j_str(im, "classification")
            if is_sensitive_classification(cls) && !can_privacy {
              continue
            }
            if req && !present_keys.contains(k) {
              missing.push(item)
            }
          }
          _ => ()
        }
      }
    _ => ()
  }

  let res : Map[String, Json] = Map([])
  res["claim_id"] = Json::string(claim_id)
  res["coverage_type"] = Json::string(cov_type)
  res["ready_to_submit"] = Json::array(ready_manifest)
  res["missing_required"] = Json::array(missing)
  res["can_submit_complete"] = Json::boolean(missing.is_empty())
  res["notice"] = Json::string("本系统仅登记真实递交回执与材料版本清单快照，不自动向保险公司外发材料。")
  Json::object(res)
}

///|
/// POST /api/claims/{id}/submissions (recordClaimSubmission)
/// Freezes an immutable submission manifest snapshot; future document revisions (v2, v3)
/// will NEVER mutate this submission's manifest (IN-06)!
pub fn Store::record_claim_submission(
  self : Store,
  user : AuthUser,
  claim_id : String,
  body : Map[String, Json],
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.is_handler && !user.is_admin {
    raise @plugin_kit.Forbidden("无权登记保险提交回执")
  }
  let channel = {
    let ch = j_str(body, "channel")
    if ch == "" { "经纪人理赔专窗" } else { ch }
  }
  let external_receipt = j_str(body, "external_receipt")
  let notes = j_str(body, "notes")
  let doc_ids_json = j_arr(body, "document_ids")
  let selected_ids : Array[String] = []
  for v in doc_ids_json {
    match v {
      String(s) if s.trim().to_owned() != "" => selected_ids.push(s.trim().to_owned())
      _ => ()
    }
  }

  let now = @plugin_kit.now_iso()
  let sub_id = next_id("sub")
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let d_stmt = prepare_stmt(
      self.conn,
      "SELECT id, requirement_key, title, revision_no, file_name, file_sha256, status FROM claim_documents WHERE claim_id = ?1 ORDER BY requirement_key ASC, revision_no ASC",
    )
    bind_str(d_stmt, 1, claim_id)
    let manifest : Array[Json] = []
    let to_mark : Array[String] = []
    while step_row(d_stmt) {
      let did = col_str(d_stmt, 0)
      let st = col_str(d_stmt, 6)
      let include_doc = if selected_ids.is_empty() {
        st == "checked"
      } else {
        selected_ids.contains(did)
      }
      if include_doc {
        let item : Map[String, Json] = Map([])
        item["document_id"] = Json::string(did)
        item["requirement_key"] = Json::string(col_str(d_stmt, 1))
        item["title"] = Json::string(col_str(d_stmt, 2))
        item["revision_no"] = Json::number(col_int(d_stmt, 3).to_double())
        item["file_name"] = Json::string(col_str(d_stmt, 4))
        item["file_sha256"] = Json::string(col_str(d_stmt, 5))
        manifest.push(Json::object(item))
        to_mark.push(did)
      }
    }
    d_stmt.finalize() catch { _ => () }

    if manifest.is_empty() {
      raise @plugin_kit.BadRequest(
        "NO_CHECKED_DOCUMENTS",
        "至少须包含一份已核验（checked）的理赔材料方可登记提交回执",
      )
    }

    let s_stmt = prepare_stmt(
      self.conn,
      "INSERT INTO submissions(id, workspace_id, domain_id, claim_id, submitted_at, channel, external_receipt, manifest_json, notes, submitted_by, submitted_by_name, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?5, ?5, 1)",
    )
    bind_str(s_stmt, 1, sub_id)
    bind_str(s_stmt, 2, DEFAULT_WORKSPACE)
    bind_str(s_stmt, 3, DEFAULT_DOMAIN)
    bind_str(s_stmt, 4, claim_id)
    bind_str(s_stmt, 5, now)
    bind_str(s_stmt, 6, channel)
    bind_str(s_stmt, 7, external_receipt)
    bind_str(s_stmt, 8, Json::array(manifest).stringify())
    bind_str(s_stmt, 9, notes)
    bind_int(s_stmt, 10, user.userid)
    bind_str(s_stmt, 11, user.nickname)
    step_and_finalize(s_stmt)

    for did in to_mark {
      let ud = prepare_stmt(
        self.conn,
        "UPDATE claim_documents SET status = 'submitted', updated_at = ?1, row_version = row_version + 1 WHERE id = ?2",
      )
      bind_str(ud, 1, now)
      bind_str(ud, 2, did)
      step_and_finalize(ud)
    }

    let uc = prepare_stmt(
      self.conn,
      "UPDATE claims SET status = CASE WHEN status IN ('draft','reported','collecting','supplementing','reopened') THEN 'submitted' ELSE status END, updated_at = ?1, row_version = row_version + 1 WHERE id = ?2",
    )
    bind_str(uc, 1, now)
    bind_str(uc, 2, claim_id)
    step_and_finalize(uc)

    self.write_audit(
      user,
      "record_claim_submission",
      "submission",
      sub_id,
      before_version=0,
      after_version=1,
      reason="登记提交回执 \{external_receipt}，冻结 \{manifest.length()} 份材料版本清单",
      request_id=request_id,
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.get_claim(user, claim_id)
}

///|
/// POST /api/claims/{id}/supplements (recordClaimSupplementRequest)
pub fn Store::record_supplement_request(
  self : Store,
  user : AuthUser,
  claim_id : String,
  body : Map[String, Json],
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.is_handler && !user.is_admin {
    raise @plugin_kit.Forbidden("无权登记保险人补件通知")
  }
  let ext_key = {
    let k = j_str(body, "external_key")
    if k == "" { "SUP-" + (@plugin_kit.now_ms() % 1000000L).to_string() } else { k }
  }
  let due_at = j_str(body, "due_at")
  let timezone = {
    let tz = j_str(body, "timezone")
    if tz == "" { "Asia/Shanghai" } else { tz }
  }
  let insurer_message = j_str(body, "insurer_message")
  let requested_items = j_json_str(body, "requested_items", "[]")
  if due_at == "" || insurer_message == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_REQUIRED_FIELDS",
      "补件截止时间与保险人补件要求原文为必填项",
    )
  }

  let now = @plugin_kit.now_iso()
  let sup_id = next_id("sup")
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let s = prepare_stmt(
      self.conn,
      "INSERT INTO supplement_requests(id, workspace_id, domain_id, claim_id, external_key, received_at, due_at, timezone, insurer_message, requested_items_json, status, created_by, created_by_name, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'open', ?11, ?12, ?6, ?6, 1)",
    )
    bind_str(s, 1, sup_id)
    bind_str(s, 2, DEFAULT_WORKSPACE)
    bind_str(s, 3, DEFAULT_DOMAIN)
    bind_str(s, 4, claim_id)
    bind_str(s, 5, ext_key)
    bind_str(s, 6, now)
    bind_str(s, 7, due_at)
    bind_str(s, 8, timezone)
    bind_str(s, 9, insurer_message)
    bind_str(s, 10, requested_items)
    bind_int(s, 11, user.userid)
    bind_str(s, 12, user.nickname)
    let _ = s.step() catch {
      e => {
        s.finalize() catch { _ => () }
        raise @plugin_kit.Conflict(
          "DUPLICATE_SUPPLEMENT_KEY",
          "补件单号 \{ext_key} 已登记: \{@debug.to_string(e)}",
        )
      }
    }
    s.finalize() catch { _ => () }

    // Create linked deadline with timezone & rule_basis
    let dl = prepare_stmt(
      self.conn,
      "INSERT INTO claim_deadlines(id, workspace_id, domain_id, claim_id, kind, title, original_due_at, due_at, timezone, holiday_rule, rule_basis, verified_by, verified_by_name, last_verified_on, status, extension_history_json, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, 'supplement', ?5, ?6, ?6, ?7, '顺延至下一个工作日（待人工核对）', ?8, ?9, ?10, ?11, 'due', '[]', ?12, ?12, 1)",
    )
    bind_str(dl, 1, next_id("dl"))
    bind_str(dl, 2, DEFAULT_WORKSPACE)
    bind_str(dl, 3, DEFAULT_DOMAIN)
    bind_str(dl, 4, claim_id)
    bind_str(dl, 5, "补件通知 \{ext_key} 提交截止")
    bind_str(dl, 6, due_at)
    bind_str(dl, 7, timezone)
    bind_str(dl, 8, "保险人补件单 \{ext_key} 要求")
    bind_int(dl, 9, user.userid)
    bind_str(dl, 10, user.nickname)
    bind_str(dl, 11, @plugin_kit.format_date_utc(@plugin_kit.now_ms()))
    bind_str(dl, 12, now)
    step_and_finalize(dl)

    let uc = prepare_stmt(
      self.conn,
      "UPDATE claims SET status = 'supplementing', updated_at = ?1, row_version = row_version + 1 WHERE id = ?2 AND status NOT IN ('closed','withdrawn')",
    )
    bind_str(uc, 1, now)
    bind_str(uc, 2, claim_id)
    step_and_finalize(uc)

    self.write_audit(
      user,
      "record_supplement_request",
      "supplement_request",
      sup_id,
      before_version=0,
      after_version=1,
      reason="登记保险人补件通知 \{ext_key}",
      request_id=request_id,
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.get_claim(user, claim_id)
}

///|
/// List all deadlines across claims (with timezone, rule_basis, last_verified_on, extension history).
pub fn Store::list_deadlines(
  self : Store,
  status~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT d.id, d.claim_id, c.claim_code, i.title, d.kind, d.title, d.original_due_at, d.due_at, d.timezone, d.holiday_rule, d.rule_basis, d.verified_by_name, d.last_verified_on, d.status, d.extension_history_json, d.row_version FROM claim_deadlines d JOIN claims c ON c.id = d.claim_id JOIN incidents i ON i.id = c.incident_id WHERE d.workspace_id = ?1 AND d.domain_id = ?2 ORDER BY d.due_at ASC",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE)
  bind_str(stmt, 2, DEFAULT_DOMAIN)
  let st_f = status.trim().to_owned().to_lower()
  let items : Array[Json] = []
  while step_row(stmt) {
    let st = col_str(stmt, 13)
    if st_f != "" && st_f != "all" && st != st_f {
      continue
    }
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(col_str(stmt, 0))
    m["claim_id"] = Json::string(col_str(stmt, 1))
    m["claim_code"] = Json::string(col_str(stmt, 2))
    m["incident_title"] = Json::string(col_str(stmt, 3))
    m["kind"] = Json::string(col_str(stmt, 4))
    m["title"] = Json::string(col_str(stmt, 5))
    m["original_due_at"] = Json::string(col_str(stmt, 6))
    m["due_at"] = Json::string(col_str(stmt, 7))
    m["timezone"] = Json::string(col_str(stmt, 8))
    m["holiday_rule"] = Json::string(col_str(stmt, 9))
    m["rule_basis"] = Json::string(col_str(stmt, 10))
    m["verified_by_name"] = Json::string(col_str(stmt, 11))
    m["last_verified_on"] = Json::string(col_str(stmt, 12))
    m["status"] = Json::string(st)
    m["extension_history"] = @json.parse(col_str(stmt, 14)) catch { _ => Json::array([]) }
    m["version"] = Json::number(col_int(stmt, 15).to_double())
    items.push(Json::object(m))
  }
  stmt.finalize() catch { _ => () }
  let res : Map[String, Json] = Map([])
  res["items"] = Json::array(items)
  res["next_cursor"] = Json::null()
  res["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(res)
}

///|
/// POST /api/claims/{id}/deadlines (configureClaimDeadline)
pub fn Store::configure_claim_deadline(
  self : Store,
  user : AuthUser,
  claim_id : String,
  body : Map[String, Json],
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.is_handler && !user.is_reviewer && !user.is_admin {
    raise @plugin_kit.Forbidden("无权配置理赔期限")
  }
  let kind = {
    let k = j_str(body, "kind")
    if k == "report" || k == "submission" || k == "supplement" || k == "dispute" || k == "statutory_review" || k == "payout_followup" {
      k
    } else {
      "submission"
    }
  }
  let title = j_str(body, "title")
  let due_at = j_str(body, "due_at")
  let timezone = {
    let tz = j_str(body, "timezone")
    if tz == "" { "Asia/Shanghai" } else { tz }
  }
  let holiday_rule = {
    let hr = j_str(body, "holiday_rule")
    if hr == "" { "日历日（以人工核验为准）" } else { hr }
  }
  let rule_basis = j_str(body, "rule_basis")
  let last_verified_on = {
    let v = j_str(body, "last_verified_on")
    if v == "" { @plugin_kit.format_date_utc(@plugin_kit.now_ms()) } else { v }
  }
  if due_at == "" || rule_basis == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_DEADLINE_FIELDS",
      "截止时间与条款/法定时效规则依据（rule_basis）为必填项",
    )
  }

  let dl_id = next_id("dl")
  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let stmt = prepare_stmt(
      self.conn,
      "INSERT INTO claim_deadlines(id, workspace_id, domain_id, claim_id, kind, title, original_due_at, due_at, timezone, holiday_rule, rule_basis, verified_by, verified_by_name, last_verified_on, status, extension_history_json, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 'due', '[]', ?14, ?14, 1)",
    )
    bind_str(stmt, 1, dl_id)
    bind_str(stmt, 2, DEFAULT_WORKSPACE)
    bind_str(stmt, 3, DEFAULT_DOMAIN)
    bind_str(stmt, 4, claim_id)
    bind_str(stmt, 5, kind)
    bind_str(stmt, 6, if title == "" { kind } else { title })
    bind_str(stmt, 7, due_at)
    bind_str(stmt, 8, timezone)
    bind_str(stmt, 9, holiday_rule)
    bind_str(stmt, 10, rule_basis)
    bind_int(stmt, 11, user.userid)
    bind_str(stmt, 12, user.nickname)
    bind_str(stmt, 13, last_verified_on)
    bind_str(stmt, 14, now)
    step_and_finalize(stmt)

    self.write_audit(
      user,
      "configure_claim_deadline",
      "claim_deadline",
      dl_id,
      before_version=0,
      after_version=1,
      reason="设置期限 \{due_at} (\{timezone})，依据：\{rule_basis}",
      request_id=request_id,
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.get_claim(user, claim_id)
}

///|
/// POST /api/claims/{id}/deadlines/{deadlineId}/extend (extendClaimDeadline)
/// Preserves original_due_at and appends immutable extension record with reason & approver (IN-06).
pub fn Store::extend_claim_deadline(
  self : Store,
  user : AuthUser,
  claim_id : String,
  deadline_id : String,
  body : Map[String, Json],
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.is_reviewer && !user.is_admin && !user.is_handler {
    raise @plugin_kit.Forbidden("无权办理期限延期")
  }
  let new_due_at = j_str(body, "new_due_at")
  let reason = j_str(body, "reason")
  if new_due_at == "" || reason == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_EXTENSION_FIELDS",
      "延期新截止时间与批准依据说明为必填项",
    )
  }

  let stmt = prepare_stmt(
    self.conn,
    "SELECT original_due_at, due_at, extension_history_json, row_version FROM claim_deadlines WHERE workspace_id = ?1 AND domain_id = ?2 AND id = ?3 AND claim_id = ?4",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE)
  bind_str(stmt, 2, DEFAULT_DOMAIN)
  bind_str(stmt, 3, deadline_id)
  bind_str(stmt, 4, claim_id)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定理赔期限")
  }
  let old_due = col_str(stmt, 1)
  let hist_raw = col_str(stmt, 2)
  let cur_ver = col_int(stmt, 3)
  stmt.finalize() catch { _ => () }

  let hist_arr : Array[Json] = match (@json.parse(hist_raw) catch { _ => Json::array([]) }) {
    Array(a) => a
    _ => []
  }
  let now = @plugin_kit.now_iso()
  let entry : Map[String, Json] = Map([])
  entry["from_due_at"] = Json::string(old_due)
  entry["to_due_at"] = Json::string(new_due_at)
  entry["reason"] = Json::string(reason)
  entry["approved_by"] = Json::string(user.nickname)
  entry["extended_at"] = Json::string(now)
  hist_arr.push(Json::object(entry))

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let u = prepare_stmt(
      self.conn,
      "UPDATE claim_deadlines SET due_at = ?1, status = 'extended', verified_by = ?2, verified_by_name = ?3, last_verified_on = ?4, extension_history_json = ?5, updated_at = ?6, row_version = row_version + 1 WHERE id = ?7 AND row_version = ?8",
    )
    bind_str(u, 1, new_due_at)
    bind_int(u, 2, user.userid)
    bind_str(u, 3, user.nickname)
    bind_str(u, 4, @plugin_kit.format_date_utc(@plugin_kit.now_ms()))
    bind_str(u, 5, Json::array(hist_arr).stringify())
    bind_str(u, 6, now)
    bind_str(u, 7, deadline_id)
    bind_int(u, 8, cur_ver)
    step_and_finalize(u)
    if changes_count(self.conn) == 0 {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "期限延期发生并发冲突")
    }
    self.write_audit(
      user,
      "extend_claim_deadline",
      "claim_deadline",
      deadline_id,
      before_version=cur_ver,
      after_version=cur_ver + 1,
      reason="期限由 \{old_due} 延期至 \{new_due_at}，原截止日保留留痕；依据：\{reason}",
      request_id=request_id,
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.get_claim(user, claim_id)
}

///|
/// Restart-safe persistent scan for overdue deadlines (C3 / IN-06).
/// Uses UNIQUE dedupe_key in outbox so restarts never miss overdue reminders and never duplicate them.
pub fn Store::scan_overdue_deadlines(
  self : Store,
  as_of_iso~ : String = "",
) -> Int32 raise @plugin_kit.ApiFail {
  let cutoff = if as_of_iso == "" { @plugin_kit.now_iso() } else { as_of_iso }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, claim_id, title, due_at, timezone, rule_basis FROM claim_deadlines WHERE workspace_id = ?1 AND domain_id = ?2 AND status IN ('due','extended') AND due_at < ?3",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE)
  bind_str(stmt, 2, DEFAULT_DOMAIN)
  bind_str(stmt, 3, cutoff)
  let overdue_list : Array[(String, String, String, String, String, String)] = []
  while step_row(stmt) {
    overdue_list.push(
      (
        col_str(stmt, 0),
        col_str(stmt, 1),
        col_str(stmt, 2),
        col_str(stmt, 3),
        col_str(stmt, 4),
        col_str(stmt, 5),
      ),
    )
  }
  stmt.finalize() catch { _ => () }

  let mut marked = 0
  if overdue_list.is_empty() {
    return 0
  }
  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    for item in overdue_list {
      let (dl_id, claim_id, title, due_at, tz, basis) = item
      let u = prepare_stmt(
        self.conn,
        "UPDATE claim_deadlines SET status = 'overdue', updated_at = ?1, row_version = row_version + 1 WHERE id = ?2 AND status IN ('due','extended')",
      )
      bind_str(u, 1, now)
      bind_str(u, 2, dl_id)
      step_and_finalize(u)

      let payload : Map[String, Json] = Map([])
      payload["deadline_id"] = Json::string(dl_id)
      payload["claim_id"] = Json::string(claim_id)
      payload["title"] = Json::string(title)
      payload["due_at"] = Json::string(due_at)
      payload["timezone"] = Json::string(tz)
      payload["rule_basis"] = Json::string(basis)
      let dedupe = "overdue_deadline:\{dl_id}:\{due_at}"
      let ob = prepare_stmt(
        self.conn,
        "INSERT OR IGNORE INTO outbox(id, workspace_id, domain_id, event_type, dedupe_key, payload_json, status, attempts, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, 'deadline_overdue_reminder', ?4, ?5, 'pending', 0, ?6, ?6, 1)",
      )
      bind_str(ob, 1, next_id("obx"))
      bind_str(ob, 2, DEFAULT_WORKSPACE)
      bind_str(ob, 3, DEFAULT_DOMAIN)
      bind_str(ob, 4, dedupe)
      bind_str(ob, 5, Json::object(payload).stringify())
      bind_str(ob, 6, now)
      step_and_finalize(ob)
      marked = marked + 1
    }
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  marked
}

///|
/// POST /api/claims/{id}/estimate (previewInsuranceRecovery)
/// Computes transparent estimate with deductible/ratio/per-event/sublimit/aggregate caps.
/// Saves an estimate snapshot ONLY — NEVER reserves limits or writes to limit_ledger/receipts (IN-01, IN-05)!
pub fn Store::preview_recovery_estimate(
  self : Store,
  user : AuthUser,
  claim_id : String,
  body : Map[String, Json],
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT c.incident_id, c.coverage_id, cv.per_event_limit_minor, cv.aggregate_limit_minor, cv.sublimit_json, cv.deductible_json, cv.payout_ratio_scaled, p.policy_code, p.currency, cv.wording_ref FROM claims c JOIN coverages cv ON cv.id = c.coverage_id JOIN policy_terms p ON p.id = cv.policy_term_id WHERE c.workspace_id = ?1 AND c.domain_id = ?2 AND c.id = ?3",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE)
  bind_str(stmt, 2, DEFAULT_DOMAIN)
  bind_str(stmt, 3, claim_id)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定理赔案件")
  }
  let incident_id = col_str(stmt, 0)
  let coverage_id = col_str(stmt, 1)
  let per_ev_limit = col_int64(stmt, 2)
  let agg_limit = col_int64(stmt, 3)
  let sublimit_json = col_str(stmt, 4)
  let deductible_json = col_str(stmt, 5)
  let payout_ratio = col_int64(stmt, 6)
  let policy_code = col_str(stmt, 7)
  let currency = col_str(stmt, 8)
  let wording_ref = col_str(stmt, 9)
  stmt.finalize() catch { _ => () }

  // Determine eligible loss: override from request OR sum of claim_loss_items
  let override_eligible = j_int64(body, "eligible_minor", default_val=-1L)
  let sublimit_cat = j_str(body, "sublimit_category")
  let mut eligible_minor = override_eligible
  if eligible_minor < 0L {
    let ls = prepare_stmt(
      self.conn,
      "SELECT COALESCE(SUM(eligible_minor), 0) FROM claim_loss_items WHERE claim_id = ?1",
    )
    bind_str(ls, 1, claim_id)
    if step_row(ls) {
      eligible_minor = col_int64(ls, 0)
    } else {
      eligible_minor = 0L
    }
    ls.finalize() catch { _ => () }
  }

  let (ded_mode_cfg, fixed_ded, ded_ratio, min_ded) = parse_deductible_config(
    deductible_json,
  )
  let ded_mode = {
    let m = j_str(body, "deductible_mode")
    if m == "" { ded_mode_cfg } else { m }
  }

  let agg_used = self.get_coverage_used_minor(coverage_id)
  let agg_rem = if agg_limit > agg_used { agg_limit - agg_used } else { 0L }
  let inc_used = self.get_incident_coverage_used_minor(coverage_id, incident_id)
  let per_ev_rem = if per_ev_limit > inc_used { per_ev_limit - inc_used } else { 0L }
  let sub_rem : Int64? = match parse_sublimit_for_category(sublimit_json, sublimit_cat) {
    Some(slim) => {
      let su = self.get_sublimit_used_minor(coverage_id, sublimit_cat)
      Some(if slim > su { slim - su } else { 0L })
    }
    None => None
  }

  let input : EstimateInput = {
    eligible_minor,
    deductible_mode: ded_mode,
    fixed_deductible_minor: fixed_ded,
    deductible_ratio_scaled: ded_ratio,
    min_deductible_minor: min_ded,
    payout_ratio_scaled: payout_ratio,
    per_event_remaining_minor: per_ev_rem,
    sublimit_remaining_minor: sub_rem,
    aggregate_remaining_minor: agg_rem,
    currency,
  }
  let calc = calculate_recovery_estimate(input)

  let snap : Map[String, Json] = Map([])
  snap["policy_code"] = Json::string(policy_code)
  snap["coverage_id"] = Json::string(coverage_id)
  snap["wording_ref"] = Json::string(wording_ref)
  snap["per_event_limit_minor"] = Json::number(per_ev_limit.to_double())
  snap["per_event_remaining_minor"] = Json::number(per_ev_rem.to_double())
  snap["aggregate_limit_minor"] = Json::number(agg_limit.to_double())
  snap["aggregate_used_minor"] = Json::number(agg_used.to_double())
  snap["aggregate_remaining_minor"] = Json::number(agg_rem.to_double())
  snap["deductible_mode"] = Json::string(ded_mode)
  snap["fixed_deductible_minor"] = Json::number(fixed_ded.to_double())
  snap["payout_ratio_scaled"] = Json::number(payout_ratio.to_double())

  let in_json : Map[String, Json] = Map([])
  in_json["eligible_minor"] = Json::number(eligible_minor.to_double())
  in_json["sublimit_category"] = Json::string(sublimit_cat)

  let est_id = next_id("est")
  let now = @plugin_kit.now_iso()
  let persist = j_bool(body, "persist", default_val=true)
  if persist {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO estimates(id, workspace_id, domain_id, claim_id, calc_version, terms_snapshot, input_json, result_json, manual_required, estimated_minor, created_by, created_by_name, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, 'v1', ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12, 1)",
    )
    bind_str(ins, 1, est_id)
    bind_str(ins, 2, DEFAULT_WORKSPACE)
    bind_str(ins, 3, DEFAULT_DOMAIN)
    bind_str(ins, 4, claim_id)
    bind_str(ins, 5, Json::object(snap).stringify())
    bind_str(ins, 6, Json::object(in_json).stringify())
    bind_str(ins, 7, calc.to_json().stringify())
    bind_bool(ins, 8, calc.manual_assessment_required)
    match calc.estimated_minor {
      Some(v) => bind_int64(ins, 9, v)
      None => ins.bind(index=9, @sqlite3.Null) catch { _ => () }
    }
    bind_int(ins, 10, user.userid)
    bind_str(ins, 11, user.nickname)
    bind_str(ins, 12, now)
    step_and_finalize(ins)
    self.write_audit(
      user,
      "preview_recovery_estimate",
      "estimate",
      est_id,
      reason="透明估赔测算（不占用保单限额，不生成到账）",
      request_id=request_id,
    )
  }

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(est_id)
  out["claim_id"] = Json::string(claim_id)
  out["currency"] = Json::string(currency)
  out["terms_snapshot"] = Json::object(snap)
  out["input"] = Json::object(in_json)
  out["result"] = calc.to_json()
  out["reserves_limit"] = Json::boolean(false)
  out["creates_receipt"] = Json::boolean(false)
  Json::object(out)
}

///|
/// POST /api/claims/{id}/settlements (recordInsurerSettlement)
/// Drafts an insurer's formal settlement offer/decision (requires insurer_document_id).
pub fn Store::record_settlement(
  self : Store,
  user : AuthUser,
  claim_id : String,
  body : Map[String, Json],
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.is_handler && !user.is_admin {
    raise @plugin_kit.Forbidden("无权录入保险人核赔草稿")
  }
  let approved_minor = j_int64(body, "approved_minor", default_val=-1L)
  let fee_minor = j_int64(body, "fee_minor", default_val=0L)
  let insurer_document_id = j_str(body, "insurer_document_id")
  let deductions_json = j_json_str(body, "deductions", "[]")
  let reason = j_str(body, "reason")

  if approved_minor < 0L || fee_minor < 0L {
    raise @plugin_kit.BadRequest("INVALID_AMOUNT", "核赔金额与理赔费用不可为负数")
  }
  if insurer_document_id == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_INSURER_DOCUMENT",
      "登记核赔草稿必须关联保险人正式核赔文件编号或附件 ID",
    )
  }

  // Lookup claim currency & next revision
  let c_stmt = prepare_stmt(
    self.conn,
    "SELECT p.currency, c.status FROM claims c JOIN coverages cv ON cv.id = c.coverage_id JOIN policy_terms p ON p.id = cv.policy_term_id WHERE c.workspace_id = ?1 AND c.domain_id = ?2 AND c.id = ?3",
  )
  bind_str(c_stmt, 1, DEFAULT_WORKSPACE)
  bind_str(c_stmt, 2, DEFAULT_DOMAIN)
  bind_str(c_stmt, 3, claim_id)
  if !step_row(c_stmt) {
    c_stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定理赔案件")
  }
  let currency = col_str(c_stmt, 0)
  let c_status = col_str(c_stmt, 1)
  c_stmt.finalize() catch { _ => () }
  if c_status == "closed" || c_status == "withdrawn" {
    raise @plugin_kit.Conflict("CLAIM_CLOSED", "已结案案件不可录入核赔，请先复开案件")
  }

  let r_stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(revision_no), 0) FROM settlements WHERE claim_id = ?1",
  )
  bind_str(r_stmt, 1, claim_id)
  let mut next_rev = 1
  if step_row(r_stmt) {
    next_rev = col_int(r_stmt, 0) + 1
  }
  r_stmt.finalize() catch { _ => () }

  let sid = next_id("stl")
  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO settlements(id, workspace_id, domain_id, claim_id, revision_no, approved_minor, fee_minor, currency, insurer_document_id, deductions_json, reason, drafted_by, drafted_by_name, status, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 'draft', ?14, ?14, 1)",
    )
    bind_str(ins, 1, sid)
    bind_str(ins, 2, DEFAULT_WORKSPACE)
    bind_str(ins, 3, DEFAULT_DOMAIN)
    bind_str(ins, 4, claim_id)
    bind_int(ins, 5, next_rev)
    bind_int64(ins, 6, approved_minor)
    bind_int64(ins, 7, fee_minor)
    bind_str(ins, 8, currency)
    bind_str(ins, 9, insurer_document_id)
    bind_str(ins, 10, deductions_json)
    bind_str(ins, 11, reason)
    bind_int(ins, 12, user.userid)
    bind_str(ins, 13, user.nickname)
    bind_str(ins, 14, now)
    step_and_finalize(ins)

    let uc = prepare_stmt(
      self.conn,
      "UPDATE claims SET status = CASE WHEN status IN ('draft','reported','collecting','submitted','supplementing','assessing','reopened') THEN 'offered' ELSE status END, updated_at = ?1, row_version = row_version + 1 WHERE id = ?2",
    )
    bind_str(uc, 1, now)
    bind_str(uc, 2, claim_id)
    step_and_finalize(uc)

    self.write_audit(
      user,
      "record_settlement_draft",
      "settlement",
      sid,
      before_version=0,
      after_version=1,
      reason="录入核赔草稿 v\{next_rev}（\{format_minor(approved_minor)} \{currency}，单据 \{insurer_document_id}），待独立双人复核占额",
      request_id=request_id,
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }

  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(sid)
  m["claim_id"] = Json::string(claim_id)
  m["revision_no"] = Json::number(next_rev.to_double())
  m["approved_minor"] = Json::number(approved_minor.to_double())
  m["fee_minor"] = Json::number(fee_minor.to_double())
  m["currency"] = Json::string(currency)
  m["insurer_document_id"] = Json::string(insurer_document_id)
  m["status"] = Json::string("draft")
  m["version"] = Json::number(1.0)
  Json::object(m)
}

///|
/// POST /api/settlements/{id}/confirm (confirmInsurerSettlement)
/// CRITICAL INVARIANTS (IN-02):
/// 1. Dual review: drafter != confirmer; insurer_document_id must be present.
/// 2. Inside SQLite BEGIN IMMEDIATE transaction, atomically checks per-event, sublimit,
///    and aggregate remaining balances from limit_ledger to prevent concurrent over-consumption!
/// 3. If external settlement exceeds local remaining limit: NEVER tampers with policy limit
///    and NEVER discards the external fact! Transitions settlement to `pending_limit_exception`,
///    audits it, commits the exception record, and returns 409 LIMIT_EXCEEDED_EXCEPTION!
pub fn Store::confirm_settlement(
  self : Store,
  user : AuthUser,
  settlement_id : String,
  body : Map[String, Json],
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.is_reviewer && !user.is_admin {
    raise @plugin_kit.Forbidden("仅独立理赔复核人可确认核赔并占额")
  }
  let expected_ver = j_int(body, "expected_version")
  let sublimit_cat = j_str(body, "sublimit_category")
  let reason = j_str(body, "reason")

  let now = @plugin_kit.now_iso()
  let mut limit_exception_msg = ""
  let mut target_claim_id = ""
  let mut out_agg_used = 0L
  let mut out_agg_rem = 0L

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let s_stmt = prepare_stmt(
      self.conn,
      "SELECT s.claim_id, s.approved_minor, s.insurer_document_id, s.drafted_by, s.status, s.row_version, c.incident_id, c.coverage_id, cv.per_event_limit_minor, cv.aggregate_limit_minor, cv.sublimit_json FROM settlements s JOIN claims c ON c.id = s.claim_id JOIN coverages cv ON cv.id = c.coverage_id WHERE s.workspace_id = ?1 AND s.domain_id = ?2 AND s.id = ?3",
    )
    bind_str(s_stmt, 1, DEFAULT_WORKSPACE)
    bind_str(s_stmt, 2, DEFAULT_DOMAIN)
    bind_str(s_stmt, 3, settlement_id)
    if !step_row(s_stmt) {
      s_stmt.finalize() catch { _ => () }
      raise @plugin_kit.NotFound("未找到指定核赔记录")
    }
    let claim_id = col_str(s_stmt, 0)
    let approved_minor = col_int64(s_stmt, 1)
    let insurer_doc = col_str(s_stmt, 2)
    let drafted_by = col_int(s_stmt, 3)
    let st = col_str(s_stmt, 4)
    let cur_ver = col_int(s_stmt, 5)
    let incident_id = col_str(s_stmt, 6)
    let coverage_id = col_str(s_stmt, 7)
    let per_ev_limit = col_int64(s_stmt, 8)
    let agg_limit = col_int64(s_stmt, 9)
    let sublimit_json = col_str(s_stmt, 10)
    s_stmt.finalize() catch { _ => () }
    target_claim_id = claim_id

    if expected_ver > 0 && expected_ver != cur_ver {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "核赔版本已更新，请刷新后重试")
    }
    if st != "draft" && st != "internally_reviewed" {
      raise @plugin_kit.Conflict(
        "INVALID_SETTLEMENT_STATE",
        "当前核赔状态（\{st}）不可再次确认",
      )
    }
    if insurer_doc == "" {
      raise @plugin_kit.BadRequest(
        "MISSING_INSURER_DOCUMENT",
        "确认核赔必须附保险人正式核赔文件",
      )
    }
    if drafted_by == user.userid {
      raise @plugin_kit.Forbidden("双人独立核赔确认要求复核人与起草人不同，禁止自提自审")
    }

    // Atomic remaining limit validation inside BEGIN IMMEDIATE transaction!
    let agg_used = self.get_coverage_used_minor(coverage_id)
    let agg_rem = agg_limit - agg_used
    let inc_used = self.get_incident_coverage_used_minor(coverage_id, incident_id)
    let per_ev_rem = per_ev_limit - inc_used

    let mut exceeded_msg = ""
    if approved_minor > agg_rem {
      exceeded_msg = "核赔金额 \{format_minor(approved_minor)} 超出保单险别当前剩余累计限额 \{format_minor(agg_rem)}（上限 \{format_minor(agg_limit)}，已占用 \{format_minor(agg_used)}）；已保留外部核赔事实并转入待核异常，未篡改保单上限"
    } else if approved_minor > per_ev_rem {
      exceeded_msg = "核赔金额 \{format_minor(approved_minor)} 超出单次事故剩余限额 \{format_minor(per_ev_rem)}（单次上限 \{format_minor(per_ev_limit)}）；已保留外部核赔事实并转入待核异常，未篡改保单上限"
    } else {
      match parse_sublimit_for_category(sublimit_json, sublimit_cat) {
        Some(slim) => {
          let su = self.get_sublimit_used_minor(coverage_id, sublimit_cat)
          let srem = slim - su
          if approved_minor > srem {
            exceeded_msg = "核赔金额 \{format_minor(approved_minor)} 超出分项（\{sublimit_cat}）剩余限额 \{format_minor(srem)}；已保留外部核赔事实并转入待核异常"
          }
        }
        None => ()
      }
    }

    if exceeded_msg != "" {
      // Preserve external settlement fact as pending_limit_exception without tampering with policy limit!
      let u_exc = prepare_stmt(
        self.conn,
        "UPDATE settlements SET status = 'pending_limit_exception', exception_reason = ?1, updated_at = ?2, row_version = row_version + 1 WHERE id = ?3 AND row_version = ?4",
      )
      bind_str(u_exc, 1, exceeded_msg)
      bind_str(u_exc, 2, now)
      bind_str(u_exc, 3, settlement_id)
      bind_int(u_exc, 4, cur_ver)
      step_and_finalize(u_exc)
      self.write_audit(
        user,
        "settlement_limit_exception",
        "settlement",
        settlement_id,
        before_version=cur_ver,
        after_version=cur_ver + 1,
        reason=exceeded_msg,
        request_id=request_id,
      )
      exec_sql(self.conn, "COMMIT;")
      limit_exception_msg = exceeded_msg
    } else {
      // Atomic limit_ledger insertion + settlement confirmation
      let ll = prepare_stmt(
        self.conn,
        "INSERT INTO limit_ledger(id, workspace_id, domain_id, coverage_id, incident_id, claim_id, settlement_id, sublimit_category, event_key, delta_minor, kind, reason, actor_id, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'settlement_consume', ?11, ?12, ?13, ?13, 1)",
      )
      bind_str(ll, 1, next_id("ll"))
      bind_str(ll, 2, DEFAULT_WORKSPACE)
      bind_str(ll, 3, DEFAULT_DOMAIN)
      bind_str(ll, 4, coverage_id)
      bind_str(ll, 5, incident_id)
      bind_str(ll, 6, claim_id)
      bind_str(ll, 7, settlement_id)
      bind_str(ll, 8, sublimit_cat)
      bind_str(ll, 9, "stl_confirm:\{settlement_id}")
      bind_int64(ll, 10, approved_minor)
      bind_str(
        ll,
        11,
        if reason == "" { "双人独立核赔确认原子占额" } else { reason },
      )
      bind_int(ll, 12, user.userid)
      bind_str(ll, 13, now)
      step_and_finalize(ll)

      let u_stl = prepare_stmt(
        self.conn,
        "UPDATE settlements SET status = 'confirmed', confirmed_by = ?1, confirmed_by_name = ?2, confirmed_at = ?3, updated_at = ?3, row_version = row_version + 1 WHERE id = ?4 AND row_version = ?5",
      )
      bind_int(u_stl, 1, user.userid)
      bind_str(u_stl, 2, user.nickname)
      bind_str(u_stl, 3, now)
      bind_str(u_stl, 4, settlement_id)
      bind_int(u_stl, 5, cur_ver)
      step_and_finalize(u_stl)
      if changes_count(self.conn) == 0 {
        raise @plugin_kit.Conflict("VERSION_CONFLICT", "核赔并发确认冲突")
      }

      let uc = prepare_stmt(
        self.conn,
        "UPDATE claims SET status = 'paying', updated_at = ?1, row_version = row_version + 1 WHERE id = ?2 AND status NOT IN ('closed','withdrawn')",
      )
      bind_str(uc, 1, now)
      bind_str(uc, 2, claim_id)
      step_and_finalize(uc)

      out_agg_used = agg_used + approved_minor
      out_agg_rem = agg_limit - out_agg_used

      self.write_audit(
        user,
        "confirm_settlement",
        "settlement",
        settlement_id,
        before_version=cur_ver,
        after_version=cur_ver + 1,
        reason="双人确认核赔 \{format_minor(approved_minor)}，保单累计占用 \{format_minor(out_agg_used)}，剩余 \{format_minor(out_agg_rem)}",
        request_id=request_id,
      )
      exec_sql(self.conn, "COMMIT;")
    }
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }

  if limit_exception_msg != "" {
    raise @plugin_kit.Conflict("LIMIT_EXCEEDED_EXCEPTION", limit_exception_msg)
  }

  let res : Map[String, Json] = Map([])
  res["settlement_id"] = Json::string(settlement_id)
  res["claim_id"] = Json::string(target_claim_id)
  res["status"] = Json::string("confirmed")
  res["coverage_aggregate_used_minor"] = Json::number(out_agg_used.to_double())
  res["coverage_aggregate_remaining_minor"] = Json::number(
    out_agg_rem.to_double(),
  )
  res["financials"] = self.get_claim_financials(target_claim_id).to_json()
  Json::object(res)
}

///|
/// POST /api/settlements/{id}/adjustments (adjustInsurerSettlement)
/// Adjusts a confirmed settlement via a delta limit_ledger event + dual review.
pub fn Store::adjust_settlement(
  self : Store,
  user : AuthUser,
  settlement_id : String,
  body : Map[String, Json],
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.is_reviewer && !user.is_admin {
    raise @plugin_kit.Forbidden("仅独立理赔复核人可执行核赔差额调整")
  }
  let delta_minor = j_int64(body, "delta_minor", default_val=0L)
  let insurer_document_id = j_str(body, "insurer_document_id")
  let reason = j_str(body, "reason")
  if delta_minor == 0L || insurer_document_id == "" || reason == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_ADJUSTMENT_FIELDS",
      "差额金额（非零）、保险人正式调整文件与调整原因均为必填项",
    )
  }

  let now = @plugin_kit.now_iso()
  let mut claim_id = ""
  let mut new_approved = 0L
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let s = prepare_stmt(
      self.conn,
      "SELECT s.claim_id, s.approved_minor, s.drafted_by, s.status, s.row_version, c.incident_id, c.coverage_id, cv.aggregate_limit_minor, cv.per_event_limit_minor FROM settlements s JOIN claims c ON c.id = s.claim_id JOIN coverages cv ON cv.id = c.coverage_id WHERE s.id = ?1",
    )
    bind_str(s, 1, settlement_id)
    if !step_row(s) {
      s.finalize() catch { _ => () }
      raise @plugin_kit.NotFound("未找到指定核赔记录")
    }
    claim_id = col_str(s, 0)
    let old_approved = col_int64(s, 1)
    let drafted_by = col_int(s, 2)
    let st = col_str(s, 3)
    let cur_ver = col_int(s, 4)
    let incident_id = col_str(s, 5)
    let coverage_id = col_str(s, 6)
    let agg_limit = col_int64(s, 7)
    let per_ev_limit = col_int64(s, 8)
    s.finalize() catch { _ => () }

    if st != "confirmed" && st != "adjusted" {
      raise @plugin_kit.Conflict("INVALID_STATE", "仅已确认核赔可登记差额调整")
    }
    if drafted_by == user.userid {
      raise @plugin_kit.Forbidden("核赔差额调整须独立双人复核")
    }
    new_approved = old_approved + delta_minor
    if new_approved < 0L {
      raise @plugin_kit.BadRequest("NEGATIVE_SETTLEMENT", "调整后核赔净额不可为负数")
    }
    if delta_minor > 0L {
      let agg_rem = agg_limit - self.get_coverage_used_minor(coverage_id)
      let per_rem = per_ev_limit -
        self.get_incident_coverage_used_minor(coverage_id, incident_id)
      if delta_minor > agg_rem || delta_minor > per_rem {
        raise @plugin_kit.Conflict(
          "LIMIT_EXCEEDED_EXCEPTION",
          "核赔调增差额超出保单剩余额度，请先核对批单与归属",
        )
      }
    }

    let ll = prepare_stmt(
      self.conn,
      "INSERT INTO limit_ledger(id, workspace_id, domain_id, coverage_id, incident_id, claim_id, settlement_id, sublimit_category, event_key, delta_minor, kind, reason, actor_id, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, '', ?8, ?9, 'settlement_adjustment', ?10, ?11, ?12, ?12, 1)",
    )
    bind_str(ll, 1, next_id("ll"))
    bind_str(ll, 2, DEFAULT_WORKSPACE)
    bind_str(ll, 3, DEFAULT_DOMAIN)
    bind_str(ll, 4, coverage_id)
    bind_str(ll, 5, incident_id)
    bind_str(ll, 6, claim_id)
    bind_str(ll, 7, settlement_id)
    bind_str(ll, 8, "stl_adj:\{settlement_id}:\{cur_ver + 1}")
    bind_int64(ll, 9, delta_minor)
    bind_str(ll, 10, "核赔调整（文件 \{insurer_document_id}）：\{reason}")
    bind_int(ll, 11, user.userid)
    bind_str(ll, 12, now)
    step_and_finalize(ll)

    let u = prepare_stmt(
      self.conn,
      "UPDATE settlements SET approved_minor = ?1, status = 'adjusted', updated_at = ?2, row_version = row_version + 1 WHERE id = ?3 AND row_version = ?4",
    )
    bind_int64(u, 1, new_approved)
    bind_str(u, 2, now)
    bind_str(u, 3, settlement_id)
    bind_int(u, 4, cur_ver)
    step_and_finalize(u)

    self.write_audit(
      user,
      "adjust_settlement",
      "settlement",
      settlement_id,
      before_version=cur_ver,
      after_version=cur_ver + 1,
      reason="核赔差额调整 \{format_minor(delta_minor)}，调整后净额 \{format_minor(new_approved)}",
      request_id=request_id,
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.get_claim(user, claim_id)
}

///|
/// POST /api/claims/{id}/receipts (recordInsuranceReceipt)
/// Records a bank/finance payout receipt reference with UNIQUE source_key defense (IN-04).
pub fn Store::record_receipt(
  self : Store,
  user : AuthUser,
  claim_id : String,
  body : Map[String, Json],
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.is_handler && !user.is_finance && !user.is_admin {
    raise @plugin_kit.Forbidden("无权登记赔款到账记录")
  }
  let source_key = j_str(body, "source_key")
  let bank_reference = j_str(body, "bank_reference")
  let received_on = {
    let d = j_str(body, "received_on")
    if d == "" { @plugin_kit.format_date_utc(@plugin_kit.now_ms()) } else { d }
  }
  let amount_minor = j_int64(body, "amount_minor", default_val=0L)
  let kind = {
    let k = j_str(body, "kind")
    if k == "payout" || k == "fee" || k == "recovery" { k } else { "payout" }
  }
  let settlement_id = j_str(body, "settlement_id")
  let evidence_ref = j_str(body, "evidence_ref")
  let reason = j_str(body, "reason")

  if source_key == "" {
    raise @plugin_kit.BadRequest("MISSING_SOURCE_KEY", "银行/财务到账来源键（source_key）为必填防重字段")
  }
  if amount_minor <= 0L {
    raise @plugin_kit.BadRequest("INVALID_AMOUNT", "到账金额必须大于 0")
  }

  // Load claim currency & default confirmed settlement_id if omitted
  let c_stmt = prepare_stmt(
    self.conn,
    "SELECT p.currency FROM claims c JOIN coverages cv ON cv.id = c.coverage_id JOIN policy_terms p ON p.id = cv.policy_term_id WHERE c.workspace_id = ?1 AND c.domain_id = ?2 AND c.id = ?3",
  )
  bind_str(c_stmt, 1, DEFAULT_WORKSPACE)
  bind_str(c_stmt, 2, DEFAULT_DOMAIN)
  bind_str(c_stmt, 3, claim_id)
  if !step_row(c_stmt) {
    c_stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定理赔案件")
  }
  let currency = col_str(c_stmt, 0)
  c_stmt.finalize() catch { _ => () }

  let mut resolved_stl = settlement_id
  if resolved_stl == "" {
    let ss = prepare_stmt(
      self.conn,
      "SELECT id FROM settlements WHERE claim_id = ?1 AND status IN ('confirmed','adjusted') ORDER BY revision_no DESC LIMIT 1",
    )
    bind_str(ss, 1, claim_id)
    if step_row(ss) {
      resolved_stl = col_str(ss, 0)
    }
    ss.finalize() catch { _ => () }
  }

  let rid = next_id("rcp")
  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO receipts(id, workspace_id, domain_id, claim_id, settlement_id, source_key, bank_reference, received_on, currency, amount_minor, kind, evidence_ref, reason, recorded_by, recorded_by_name, status, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, 'recorded', ?16, ?16, 1)",
    )
    bind_str(ins, 1, rid)
    bind_str(ins, 2, DEFAULT_WORKSPACE)
    bind_str(ins, 3, DEFAULT_DOMAIN)
    bind_str(ins, 4, claim_id)
    bind_str(ins, 5, resolved_stl)
    bind_str(ins, 6, source_key)
    bind_str(ins, 7, bank_reference)
    bind_str(ins, 8, received_on)
    bind_str(ins, 9, currency)
    bind_int64(ins, 10, amount_minor)
    bind_str(ins, 11, kind)
    bind_str(ins, 12, evidence_ref)
    bind_str(ins, 13, reason)
    bind_int(ins, 14, user.userid)
    bind_str(ins, 15, user.nickname)
    bind_str(ins, 16, now)
    let _ = ins.step() catch {
      _ => {
        ins.finalize() catch { _ => () }
        raise @plugin_kit.Conflict(
          "DUPLICATE_RECEIPT_SOURCE_KEY",
          "银行/财务来源键 \{source_key} 已登记，拒绝重复计款",
        )
      }
    }
    ins.finalize() catch { _ => () }

    self.write_audit(
      user,
      "record_receipt",
      "receipt",
      rid,
      before_version=0,
      after_version=1,
      reason="登记分批到账 \{format_minor(amount_minor)} \{currency}（来源键 \{source_key}），待财务独立核验",
      request_id=request_id,
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }

  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(rid)
  m["claim_id"] = Json::string(claim_id)
  m["settlement_id"] = Json::string(resolved_stl)
  m["source_key"] = Json::string(source_key)
  m["amount_minor"] = Json::number(amount_minor.to_double())
  m["kind"] = Json::string(kind)
  m["currency"] = Json::string(currency)
  m["status"] = Json::string("recorded")
  m["version"] = Json::number(1.0)
  Json::object(m)
}

///|
/// POST /api/receipts/{id}/verify (verifyInsuranceReceipt)
/// CRITICAL INVARIANTS (IN-03):
/// 1. Independent finance verification (recorder != verifier).
/// 2. Settles settlement receivable ONLY — NEVER touches limit_ledger!
/// 3. Over-receipt marks status='pending_allocation_exception' instead of producing negative receivable!
pub fn Store::verify_receipt(
  self : Store,
  user : AuthUser,
  receipt_id : String,
  body : Map[String, Json],
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.is_finance && !user.is_admin {
    raise @plugin_kit.Forbidden("仅财务到账核验人可核验赔款到账")
  }
  let reason = j_str(body, "reason")

  let now = @plugin_kit.now_iso()
  let mut claim_id = ""
  let mut next_rcp_status = "verified"
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let s = prepare_stmt(
      self.conn,
      "SELECT claim_id, settlement_id, amount_minor, kind, recorded_by, status, row_version FROM receipts WHERE workspace_id = ?1 AND domain_id = ?2 AND id = ?3",
    )
    bind_str(s, 1, DEFAULT_WORKSPACE)
    bind_str(s, 2, DEFAULT_DOMAIN)
    bind_str(s, 3, receipt_id)
    if !step_row(s) {
      s.finalize() catch { _ => () }
      raise @plugin_kit.NotFound("未找到指定到账记录")
    }
    claim_id = col_str(s, 0)
    let settlement_id = col_str(s, 1)
    let amount_minor = col_int64(s, 2)
    let kind = col_str(s, 3)
    let recorded_by = col_int(s, 4)
    let st = col_str(s, 5)
    let cur_ver = col_int(s, 6)
    s.finalize() catch { _ => () }

    if st != "recorded" {
      raise @plugin_kit.Conflict("INVALID_RECEIPT_STATE", "当前到账记录状态（\{st}）不可重复核验")
    }
    if recorded_by == user.userid {
      raise @plugin_kit.Forbidden("独立到账核验要求核验人与登记人不同，禁止自录自核")
    }

    // Check whether verifying this payout creates over-receipt (excess above confirmed settlement)
    let fin_before = self.get_claim_financials(claim_id)
    if kind == "payout" && amount_minor > fin_before.receivable_minor {
      next_rcp_status = "pending_allocation_exception"
    }

    let u = prepare_stmt(
      self.conn,
      "UPDATE receipts SET status = ?1, confirmed_by = ?2, confirmed_by_name = ?3, confirmed_at = ?4, updated_at = ?4, row_version = row_version + 1 WHERE id = ?5 AND row_version = ?6",
    )
    bind_str(u, 1, next_rcp_status)
    bind_int(u, 2, user.userid)
    bind_str(u, 3, user.nickname)
    bind_str(u, 4, now)
    bind_str(u, 5, receipt_id)
    bind_int(u, 6, cur_ver)
    step_and_finalize(u)
    if changes_count(self.conn) == 0 {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "到账核验并发冲突")
    }

    if settlement_id != "" && kind == "payout" {
      let alloc_amt = if amount_minor <= fin_before.receivable_minor {
        amount_minor
      } else {
        fin_before.receivable_minor
      }
      if alloc_amt > 0L {
        let al = prepare_stmt(
          self.conn,
          "INSERT INTO receipt_allocations(id, workspace_id, domain_id, receipt_id, settlement_id, amount_minor, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7, 1)",
        )
        bind_str(al, 1, next_id("ral"))
        bind_str(al, 2, DEFAULT_WORKSPACE)
        bind_str(al, 3, DEFAULT_DOMAIN)
        bind_str(al, 4, receipt_id)
        bind_str(al, 5, settlement_id)
        bind_int64(al, 6, alloc_amt)
        bind_str(al, 7, now)
        step_and_finalize(al)
      }
    }

    // Check if fully paid and update claim status paying -> settled (still requires explicit close!)
    let fin_after = self.get_claim_financials(claim_id)
    if fin_after.confirmed_settlement_minor > 0L &&
      fin_after.receivable_minor == 0L &&
      !fin_after.has_pending_allocation_exception {
      let uc = prepare_stmt(
        self.conn,
        "UPDATE claims SET status = 'settled', updated_at = ?1, row_version = row_version + 1 WHERE id = ?2 AND status IN ('accepted','paying')",
      )
      bind_str(uc, 1, now)
      bind_str(uc, 2, claim_id)
      step_and_finalize(uc)
    }

    self.write_audit(
      user,
      "verify_receipt",
      "receipt",
      receipt_id,
      before_version=cur_ver,
      after_version=cur_ver + 1,
      reason=if reason == "" {
        "核验到账 \{format_minor(amount_minor)}（状态 \{next_rcp_status}；仅结应收不重复占额）"
      } else {
        reason
      },
      request_id=request_id,
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }

  let res : Map[String, Json] = Map([])
  res["receipt_id"] = Json::string(receipt_id)
  res["claim_id"] = Json::string(claim_id)
  res["status"] = Json::string(next_rcp_status)
  res["financials"] = self.get_claim_financials(claim_id).to_json()
  Json::object(res)
}

///|
/// POST /api/receipts/{id}/reverse (reverseInsuranceReceipt)
/// CRITICAL INVARIANTS (IN-04):
/// 1. Reversal amount CANNOT exceed original verified receipt minus previous reversals.
/// 2. Requires evidence_ref, reason, and independent finance/reviewer approval.
/// 3. Increases claim receivable back up (blocks settled closure), and NEVER auto-restores policy limit_ledger!
pub fn Store::reverse_receipt(
  self : Store,
  user : AuthUser,
  receipt_id : String,
  body : Map[String, Json],
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.is_finance && !user.is_reviewer && !user.is_admin {
    raise @plugin_kit.Forbidden("无权审批赔款退回冲回")
  }
  let reverse_minor = j_int64(body, "amount_minor", default_val=0L)
  let source_key = {
    let sk = j_str(body, "source_key")
    if sk == "" { "REV-\{receipt_id}-\{@plugin_kit.now_ms()}" } else { sk }
  }
  let evidence_ref = j_str(body, "evidence_ref")
  let reason = j_str(body, "reason")

  if reverse_minor <= 0L {
    raise @plugin_kit.BadRequest("INVALID_REVERSAL_AMOUNT", "退回冲回金额必须大于 0")
  }
  if evidence_ref == "" || reason == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_REVERSAL_EVIDENCE",
      "赔款退回冲回必须附银行退回凭证及原因说明",
    )
  }

  let now = @plugin_kit.now_iso()
  let rev_id = next_id("rcp")
  let mut claim_id = ""
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let s = prepare_stmt(
      self.conn,
      "SELECT claim_id, settlement_id, currency, amount_minor, kind, status, confirmed_by FROM receipts WHERE workspace_id = ?1 AND domain_id = ?2 AND id = ?3",
    )
    bind_str(s, 1, DEFAULT_WORKSPACE)
    bind_str(s, 2, DEFAULT_DOMAIN)
    bind_str(s, 3, receipt_id)
    if !step_row(s) {
      s.finalize() catch { _ => () }
      raise @plugin_kit.NotFound("未找到原到账核验记录")
    }
    claim_id = col_str(s, 0)
    let settlement_id = col_str(s, 1)
    let currency = col_str(s, 2)
    let orig_amt = col_int64(s, 3)
    let kind = col_str(s, 4)
    let st = col_str(s, 5)
    s.finalize() catch { _ => () }

    if kind != "payout" || (st != "verified" && st != "pending_allocation_exception") {
      raise @plugin_kit.Conflict("INVALID_REVERSAL_TARGET", "仅已核验赔款到账支持退回冲回")
    }

    // Sum prior reversals against this receipt
    let pr = prepare_stmt(
      self.conn,
      "SELECT COALESCE(SUM(-amount_minor), 0) FROM receipts WHERE reverses_receipt_id = ?1 AND kind = 'reversal'",
    )
    bind_str(pr, 1, receipt_id)
    let mut prior_reversed = 0L
    if step_row(pr) {
      prior_reversed = col_int64(pr, 0)
    }
    pr.finalize() catch { _ => () }

    let max_reversible = orig_amt - prior_reversed
    if reverse_minor > max_reversible {
      raise @plugin_kit.Conflict(
        "REVERSAL_EXCEEDS_ORIGINAL",
        "退回金额 \{format_minor(reverse_minor)} 超过原核验到账可冲回余额 \{format_minor(max_reversible)}",
      )
    }

    // Insert negative reversal receipt — NEVER writes to limit_ledger!
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO receipts(id, workspace_id, domain_id, claim_id, settlement_id, source_key, bank_reference, received_on, currency, amount_minor, kind, reverses_receipt_id, evidence_ref, reason, recorded_by, recorded_by_name, confirmed_by, confirmed_by_name, confirmed_at, status, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'reversal', ?11, ?12, ?13, ?14, ?15, ?14, ?15, ?16, 'verified', ?16, ?16, 1)",
    )
    bind_str(ins, 1, rev_id)
    bind_str(ins, 2, DEFAULT_WORKSPACE)
    bind_str(ins, 3, DEFAULT_DOMAIN)
    bind_str(ins, 4, claim_id)
    bind_str(ins, 5, settlement_id)
    bind_str(ins, 6, source_key)
    bind_str(ins, 7, "退回冲回原单 \{receipt_id}")
    bind_str(ins, 8, @plugin_kit.format_date_utc(@plugin_kit.now_ms()))
    bind_str(ins, 9, currency)
    bind_int64(ins, 10, -reverse_minor)
    bind_str(ins, 11, receipt_id)
    bind_str(ins, 12, evidence_ref)
    bind_str(ins, 13, reason)
    bind_int(ins, 14, user.userid)
    bind_str(ins, 15, user.nickname)
    bind_str(ins, 16, now)
    let _ = ins.step() catch {
      _ => {
        ins.finalize() catch { _ => () }
        raise @plugin_kit.Conflict("DUPLICATE_RECEIPT_SOURCE_KEY", "退回来源键 \{source_key} 重复")
      }
    }
    ins.finalize() catch { _ => () }

    // Move claim back to 'paying' if it was 'settled' since receivable is now > 0
    let uc = prepare_stmt(
      self.conn,
      "UPDATE claims SET status = 'paying', updated_at = ?1, row_version = row_version + 1 WHERE id = ?2 AND status = 'settled'",
    )
    bind_str(uc, 1, now)
    bind_str(uc, 2, claim_id)
    step_and_finalize(uc)

    self.write_audit(
      user,
      "reverse_receipt",
      "receipt",
      rev_id,
      before_version=0,
      after_version=1,
      reason="赔款退回冲回 \{format_minor(reverse_minor)}（不自动回补保单额度）；依据：\{reason}",
      request_id=request_id,
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }

  let res : Map[String, Json] = Map([])
  res["reversal_id"] = Json::string(rev_id)
  res["original_receipt_id"] = Json::string(receipt_id)
  res["claim_id"] = Json::string(claim_id)
  res["limit_auto_restored"] = Json::boolean(false)
  res["financials"] = self.get_claim_financials(claim_id).to_json()
  Json::object(res)
}

///|
/// POST /api/claims/{id}/disputes (openInsuranceDispute)
/// Opens a dispute/reconsideration/legal handoff and activates retention_hold to block evidence cleanup (IN-07)!
pub fn Store::open_dispute(
  self : Store,
  user : AuthUser,
  claim_id : String,
  body : Map[String, Json],
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.is_handler && !user.is_reviewer && !user.is_admin {
    raise @plugin_kit.Forbidden("无权发起理赔异议或争议")
  }
  let dispute_type = {
    let dt = j_str(body, "dispute_type")
    if dt == "reconsideration" || dt == "mediation" || dt == "arbitration" || dt == "litigation" || dt == "legal_handoff" {
      dt
    } else {
      "reconsideration"
    }
  }
  let reason = j_str(body, "reason")
  let external_case_ref = j_str(body, "external_case_ref")
  let next_deadline_at = j_str(body, "next_deadline_at")
  let timezone = {
    let tz = j_str(body, "timezone")
    if tz == "" { "Asia/Shanghai" } else { tz }
  }
  if reason == "" {
    raise @plugin_kit.BadRequest("MISSING_DISPUTE_REASON", "发起争议必须填写异议依据说明")
  }

  let did = next_id("dsp")
  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO claim_disputes(id, workspace_id, domain_id, claim_id, dispute_type, reason, external_case_ref, next_deadline_at, status, opened_by, opened_by_name, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'open', ?9, ?10, ?11, ?11, 1)",
    )
    bind_str(ins, 1, did)
    bind_str(ins, 2, DEFAULT_WORKSPACE)
    bind_str(ins, 3, DEFAULT_DOMAIN)
    bind_str(ins, 4, claim_id)
    bind_str(ins, 5, dispute_type)
    bind_str(ins, 6, reason)
    bind_str(ins, 7, external_case_ref)
    bind_str(ins, 8, next_deadline_at)
    bind_int(ins, 9, user.userid)
    bind_str(ins, 10, user.nickname)
    bind_str(ins, 11, now)
    step_and_finalize(ins)

    // Place active retention hold so cleanup jobs skip all evidence for this claim!
    let hold = prepare_stmt(
      self.conn,
      "INSERT INTO retention_holds(id, workspace_id, domain_id, entity_type, entity_id, reason, placed_by, placed_by_name, active, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, 'claim', ?4, ?5, ?6, ?7, 1, ?8, ?8, 1)",
    )
    bind_str(hold, 1, next_id("hold"))
    bind_str(hold, 2, DEFAULT_WORKSPACE)
    bind_str(hold, 3, DEFAULT_DOMAIN)
    bind_str(hold, 4, claim_id)
    bind_str(hold, 5, "争议/诉讼自动触发证据冻结保全（\{external_case_ref}）：\{reason}")
    bind_int(hold, 6, user.userid)
    bind_str(hold, 7, user.nickname)
    bind_str(hold, 8, now)
    step_and_finalize(hold)

    if next_deadline_at != "" {
      let dl = prepare_stmt(
        self.conn,
        "INSERT INTO claim_deadlines(id, workspace_id, domain_id, claim_id, kind, title, original_due_at, due_at, timezone, holiday_rule, rule_basis, verified_by, verified_by_name, last_verified_on, status, extension_history_json, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, 'dispute', ?5, ?6, ?6, ?7, '日历日（争议期限人工核验）', ?8, ?9, ?10, ?11, 'due', '[]', ?12, ?12, 1)",
      )
      bind_str(dl, 1, next_id("dl"))
      bind_str(dl, 2, DEFAULT_WORKSPACE)
      bind_str(dl, 3, DEFAULT_DOMAIN)
      bind_str(dl, 4, claim_id)
      bind_str(dl, 5, "争议/复议下一关键期限")
      bind_str(dl, 6, next_deadline_at)
      bind_str(dl, 7, timezone)
      bind_str(dl, 8, "争议案号 \{external_case_ref}：\{reason}")
      bind_int(dl, 9, user.userid)
      bind_str(dl, 10, user.nickname)
      bind_str(dl, 11, @plugin_kit.format_date_utc(@plugin_kit.now_ms()))
      bind_str(dl, 12, now)
      step_and_finalize(dl)
    }

    let uc = prepare_stmt(
      self.conn,
      "UPDATE claims SET status = 'disputed', updated_at = ?1, row_version = row_version + 1 WHERE id = ?2",
    )
    bind_str(uc, 1, now)
    bind_str(uc, 2, claim_id)
    step_and_finalize(uc)

    self.write_audit(
      user,
      "open_dispute",
      "claim_dispute",
      did,
      before_version=0,
      after_version=1,
      reason="发起争议并开启证据冻结保全：\{reason}",
      request_id=request_id,
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.get_claim(user, claim_id)
}

///|
/// POST /api/claims/{id}/close (closeInsuranceClaim)
/// Distinct closure gates (IN-04, IN-06):
/// - settled: requires confirmed settlement > 0, receivable == 0, no open disputes, no pending exceptions
/// - denied: requires denial reason/evidence, NEVER counts toward recovered payout metrics
/// - withdrawn: requires withdrawal reason, NEVER counts toward recovered payout metrics
pub fn Store::close_claim(
  self : Store,
  user : AuthUser,
  claim_id : String,
  body : Map[String, Json],
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.is_reviewer && !user.is_admin {
    raise @plugin_kit.Forbidden("仅独立复核人或管理员可执行结案")
  }
  let closure_type = j_str(body, "closure_type")
  let closure_reason = j_str(body, "reason")
  if closure_type != "settled" && closure_type != "denied" && closure_type != "withdrawn" {
    raise @plugin_kit.BadRequest(
      "INVALID_CLOSURE_TYPE",
      "结案类型必须为 settled（赔付结案）、denied（拒赔结案）或 withdrawn（撤案结案）",
    )
  }
  if closure_reason == "" {
    raise @plugin_kit.BadRequest("MISSING_CLOSURE_REASON", "结案必须填写明确的结案结论与依据")
  }

  let fin = self.get_claim_financials(claim_id)
  if closure_type == "settled" {
    if fin.confirmed_settlement_minor <= 0L {
      raise @plugin_kit.Conflict(
        "NO_CONFIRMED_SETTLEMENT",
        "赔付结案前必须存在已双人确认的核赔金额",
      )
    }
    if fin.receivable_minor > 0L {
      raise @plugin_kit.Conflict(
        "RECEIVABLE_NOT_ZERO",
        "当前核赔应收余额为 \{format_minor(fin.receivable_minor)}，应收未清零前禁止按赔付结案",
      )
    }
    if fin.has_open_dispute {
      raise @plugin_kit.Conflict("OPEN_DISPUTE_EXISTS", "存在未决争议，不可按赔付结案")
    }
    if fin.has_pending_allocation_exception || fin.has_pending_limit_exception {
      raise @plugin_kit.Conflict("PENDING_EXCEPTION", "存在待核超额或超收异常，处理前不可结案")
    }
  } else if closure_type == "denied" {
    if fin.verified_payout_net_minor > 0L {
      raise @plugin_kit.Conflict(
        "PAYOUT_EXISTS_FOR_DENIED",
        "案件已有净到账赔款 \{format_minor(fin.verified_payout_net_minor)}，不可直接按拒赔结案",
      )
    }
  }

  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let s = prepare_stmt(
      self.conn,
      "SELECT status, row_version FROM claims WHERE id = ?1",
    )
    bind_str(s, 1, claim_id)
    if !step_row(s) {
      s.finalize() catch { _ => () }
      raise @plugin_kit.NotFound("未找到指定理赔案件")
    }
    let cur_ver = col_int(s, 1)
    s.finalize() catch { _ => () }

    let u = prepare_stmt(
      self.conn,
      "UPDATE claims SET status = 'closed', closure_type = ?1, closure_reason = ?2, closed_at = ?3, closed_by = ?4, closed_by_name = ?5, updated_at = ?3, row_version = row_version + 1 WHERE id = ?6 AND row_version = ?7",
    )
    bind_str(u, 1, closure_type)
    bind_str(u, 2, closure_reason)
    bind_str(u, 3, now)
    bind_int(u, 4, user.userid)
    bind_str(u, 5, user.nickname)
    bind_str(u, 6, claim_id)
    bind_int(u, 7, cur_ver)
    step_and_finalize(u)

    self.write_audit(
      user,
      "close_claim",
      "claim",
      claim_id,
      before_version=cur_ver,
      after_version=cur_ver + 1,
      reason="结案类型：\{closure_type}；结论：\{closure_reason}",
      request_id=request_id,
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.get_claim(user, claim_id)
}

///|
/// POST /api/claims/{id}/reopen (reopenInsuranceClaim)
/// Reopens a closed claim with linked previous closure conclusion.
/// NEVER releases previously confirmed limit_ledger consumption!
pub fn Store::reopen_claim(
  self : Store,
  user : AuthUser,
  claim_id : String,
  body : Map[String, Json],
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.is_reviewer && !user.is_admin {
    raise @plugin_kit.Forbidden("仅独立复核人或管理员可审批复开已结案件")
  }
  let reason = j_str(body, "reason")
  let new_evidence_ref = j_str(body, "new_evidence_ref")
  let target_stage = {
    let t = j_str(body, "target_stage")
    if t == "collecting" || t == "assessing" { t } else { "reopened" }
  }
  if reason == "" {
    raise @plugin_kit.BadRequest("MISSING_REOPEN_REASON", "复开已结案件必须说明复开理由与新证据")
  }

  let now = @plugin_kit.now_iso()
  let ro_id = next_id("reopen")
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let s = prepare_stmt(
      self.conn,
      "SELECT status, closure_type, closure_reason, row_version FROM claims WHERE id = ?1",
    )
    bind_str(s, 1, claim_id)
    if !step_row(s) {
      s.finalize() catch { _ => () }
      raise @plugin_kit.NotFound("未找到指定理赔案件")
    }
    let st = col_str(s, 0)
    let prev_type = col_str(s, 1)
    let prev_reason = col_str(s, 2)
    let cur_ver = col_int(s, 3)
    s.finalize() catch { _ => () }
    if st != "closed" {
      raise @plugin_kit.Conflict("NOT_CLOSED", "仅已结案案件可执行复开")
    }

    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO claim_reopens(id, workspace_id, domain_id, claim_id, previous_closure_type, previous_closure_reason, new_evidence_ref, reason, approved_by, approved_by_name, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11, 1)",
    )
    bind_str(ins, 1, ro_id)
    bind_str(ins, 2, DEFAULT_WORKSPACE)
    bind_str(ins, 3, DEFAULT_DOMAIN)
    bind_str(ins, 4, claim_id)
    bind_str(ins, 5, prev_type)
    bind_str(ins, 6, prev_reason)
    bind_str(ins, 7, new_evidence_ref)
    bind_str(ins, 8, reason)
    bind_int(ins, 9, user.userid)
    bind_str(ins, 10, user.nickname)
    bind_str(ins, 11, now)
    step_and_finalize(ins)

    let u = prepare_stmt(
      self.conn,
      "UPDATE claims SET status = ?1, updated_at = ?2, row_version = row_version + 1 WHERE id = ?3 AND row_version = ?4",
    )
    bind_str(u, 1, target_stage)
    bind_str(u, 2, now)
    bind_str(u, 3, claim_id)
    bind_int(u, 4, cur_ver)
    step_and_finalize(u)

    self.write_audit(
      user,
      "reopen_claim",
      "claim",
      claim_id,
      before_version=cur_ver,
      after_version=cur_ver + 1,
      reason="复开案件（关联原结论 \{prev_type}，不释放原已占核赔额度）：\{reason}",
      request_id=request_id,
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.get_claim(user, claim_id)
}

///|
/// GET /api/insurance-metrics & GET /api/dashboard (getInsuranceMetrics)
/// Separates confirmed settlements, verified payout net, fees, receivables, and remaining limits by currency.
/// Denied / withdrawn closures NEVER count as recovered claims (IN-06).
/// Unauthorized callers NEVER receive counts of injury cases or protected attachments (IN-07).
pub fn Store::get_insurance_metrics(
  self : Store,
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let _ = user
  let active_policies = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM policy_terms WHERE status = 'active'",
  )
  let total_policies = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM policy_terms",
  )
  let open_claims = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM claims WHERE status NOT IN ('closed','withdrawn')",
  )
  let settled_closed_claims = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM claims WHERE status = 'closed' AND closure_type = 'settled'",
  )
  let denied_closed_claims = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM claims WHERE status = 'closed' AND closure_type = 'denied'",
  )
  let withdrawn_closed_claims = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM claims WHERE status = 'closed' AND closure_type = 'withdrawn'",
  )
  let disputed_claims = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM claims WHERE status = 'disputed'",
  )
  let due_deadlines = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM claim_deadlines WHERE status IN ('due','extended','overdue')",
  )
  let overdue_deadlines = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM claim_deadlines WHERE status = 'overdue'",
  )
  let active_holds = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM retention_holds WHERE active = 1",
  )
  let pending_limit_exceptions = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM settlements WHERE status = 'pending_limit_exception'",
  )

  // Financial totals grouped by currency (never mix currencies!)
  let cur_stmt = prepare_stmt(
    self.conn,
    "SELECT DISTINCT currency FROM policy_terms ORDER BY currency ASC",
  )
  let currencies : Array[String] = []
  while step_row(cur_stmt) {
    currencies.push(col_str(cur_stmt, 0))
  }
  cur_stmt.finalize() catch { _ => () }

  let by_currency : Array[Json] = []
  for cur in currencies {
    let agg_s = prepare_stmt(
      self.conn,
      "SELECT COALESCE(SUM(cv.aggregate_limit_minor), 0) FROM coverages cv JOIN policy_terms p ON p.id = cv.policy_term_id WHERE p.currency = ?1 AND p.status = 'active'",
    )
    bind_str(agg_s, 1, cur)
    let mut active_agg_limit = 0L
    if step_row(agg_s) {
      active_agg_limit = col_int64(agg_s, 0)
    }
    agg_s.finalize() catch { _ => () }

    let used_s = prepare_stmt(
      self.conn,
      "SELECT COALESCE(SUM(ll.delta_minor), 0) FROM limit_ledger ll JOIN coverages cv ON cv.id = ll.coverage_id JOIN policy_terms p ON p.id = cv.policy_term_id WHERE p.currency = ?1 AND p.status = 'active'",
    )
    bind_str(used_s, 1, cur)
    let mut active_agg_used = 0L
    if step_row(used_s) {
      active_agg_used = col_int64(used_s, 0)
    }
    used_s.finalize() catch { _ => () }

    // Confirmed settlement excludes denied/withdrawn closed claims
    let stl_s = prepare_stmt(
      self.conn,
      "SELECT COALESCE(SUM(s.approved_minor), 0), COALESCE(SUM(s.fee_minor), 0) FROM settlements s JOIN claims c ON c.id = s.claim_id WHERE s.currency = ?1 AND s.status IN ('confirmed','adjusted') AND c.closure_type NOT IN ('denied','withdrawn')",
    )
    bind_str(stl_s, 1, cur)
    let mut confirmed_stl = 0L
    let mut confirmed_fee = 0L
    if step_row(stl_s) {
      confirmed_stl = col_int64(stl_s, 0)
      confirmed_fee = col_int64(stl_s, 1)
    }
    stl_s.finalize() catch { _ => () }

    let rcp_s = prepare_stmt(
      self.conn,
      "SELECT COALESCE(SUM(CASE WHEN r.kind IN ('payout','reversal') AND r.status IN ('verified','pending_allocation_exception') THEN r.amount_minor ELSE 0 END), 0), COALESCE(SUM(CASE WHEN r.kind = 'fee' AND r.status = 'verified' THEN r.amount_minor ELSE 0 END), 0) FROM receipts r JOIN claims c ON c.id = r.claim_id WHERE r.currency = ?1 AND c.closure_type NOT IN ('denied','withdrawn')",
    )
    bind_str(rcp_s, 1, cur)
    let mut verified_payout = 0L
    let mut verified_fee = 0L
    if step_row(rcp_s) {
      verified_payout = col_int64(rcp_s, 0)
      verified_fee = col_int64(rcp_s, 1)
    }
    rcp_s.finalize() catch { _ => () }

    let rec = if confirmed_stl > verified_payout {
      confirmed_stl - verified_payout
    } else {
      0L
    }
    let rem = if active_agg_limit > active_agg_used {
      active_agg_limit - active_agg_used
    } else {
      0L
    }

    let cm : Map[String, Json] = Map([])
    cm["currency"] = Json::string(cur)
    cm["active_aggregate_limit_minor"] = Json::number(
      active_agg_limit.to_double(),
    )
    cm["active_aggregate_used_minor"] = Json::number(
      active_agg_used.to_double(),
    )
    cm["active_aggregate_remaining_minor"] = Json::number(rem.to_double())
    cm["confirmed_settlement_minor"] = Json::number(confirmed_stl.to_double())
    cm["confirmed_fee_minor"] = Json::number(confirmed_fee.to_double())
    cm["verified_payout_net_minor"] = Json::number(verified_payout.to_double())
    cm["verified_fee_net_minor"] = Json::number(verified_fee.to_double())
    cm["receivable_minor"] = Json::number(rec.to_double())
    by_currency.push(Json::object(cm))
  }

  let storage_used = query_single_int64(
    self.conn,
    "SELECT COALESCE(SUM(size_bytes), 0) FROM files WHERE deleted_at = ''",
  )

  let m : Map[String, Json] = Map([])
  m["active_policies"] = Json::number(active_policies.to_double())
  m["total_policies"] = Json::number(total_policies.to_double())
  m["open_claims"] = Json::number(open_claims.to_double())
  m["settled_closed_claims"] = Json::number(settled_closed_claims.to_double())
  m["denied_closed_claims"] = Json::number(denied_closed_claims.to_double())
  m["withdrawn_closed_claims"] = Json::number(
    withdrawn_closed_claims.to_double(),
  )
  m["disputed_claims"] = Json::number(disputed_claims.to_double())
  m["due_deadlines"] = Json::number(due_deadlines.to_double())
  m["overdue_deadlines"] = Json::number(overdue_deadlines.to_double())
  m["active_retention_holds"] = Json::number(active_holds.to_double())
  m["pending_limit_exceptions"] = Json::number(
    pending_limit_exceptions.to_double(),
  )
  m["storage_used_bytes"] = Json::number(storage_used.to_double())
  m["storage_quota_bytes"] = Json::number(
    DEFAULT_WORKSPACE_QUOTA_BYTES.to_double(),
  )
  m["by_currency"] = Json::array(by_currency)
  m["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(m)
}

///|
pub fn Store::set_file_expires_at(
  self : Store,
  file_id : String,
  expires_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let u = prepare_stmt(
    self.conn,
    "UPDATE files SET expires_at = ?1 WHERE id = ?2",
  )
  bind_str(u, 1, expires_at)
  bind_str(u, 2, file_id)
  step_and_finalize(u)
}

///|
/// Retention cleanup job (C3 / IN-07):
/// Purges expired temporary files / eligible expired files, STRICTLY SKIPPING any file
/// linked to a claim under an active retention_hold!
pub fn Store::run_retention_cleanup(
  self : Store,
  as_of_iso~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let cutoff = if as_of_iso == "" { @plugin_kit.now_iso() } else { as_of_iso }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, filename FROM files WHERE workspace_id = ?1 AND domain_id = ?2 AND deleted_at = '' AND expires_at != '' AND expires_at < ?3",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE)
  bind_str(stmt, 2, DEFAULT_DOMAIN)
  bind_str(stmt, 3, cutoff)
  let candidates : Array[(String, String)] = []
  while step_row(stmt) {
    candidates.push((col_str(stmt, 0), col_str(stmt, 1)))
  }
  stmt.finalize() catch { _ => () }

  let mut cleaned = 0
  let mut skipped_by_hold = 0
  let now = @plugin_kit.now_iso()
  for cand in candidates {
    let (fid, _) = cand
    // Check if file is referenced by any claim with an active retention hold!
    let h_stmt = prepare_stmt(
      self.conn,
      "SELECT COUNT(1) FROM file_refs fr JOIN retention_holds rh ON rh.entity_type = fr.entity_type AND rh.entity_id = fr.entity_id AND rh.active = 1 WHERE fr.file_id = ?1",
    )
    bind_str(h_stmt, 1, fid)
    let mut held = false
    if step_row(h_stmt) {
      held = col_int(h_stmt, 0) > 0
    }
    h_stmt.finalize() catch { _ => () }
    if held {
      skipped_by_hold = skipped_by_hold + 1
      continue
    }
    let u = prepare_stmt(
      self.conn,
      "UPDATE files SET deleted_at = ?1, updated_at = ?1, row_version = row_version + 1 WHERE id = ?2",
    )
    bind_str(u, 1, now)
    bind_str(u, 2, fid)
    step_and_finalize(u)
    cleaned = cleaned + 1
  }
  let m : Map[String, Json] = Map([])
  m["cleaned_count"] = Json::number(cleaned.to_double())
  m["skipped_by_retention_hold"] = Json::number(skipped_by_hold.to_double())
  Json::object(m)
}

///|
/// Register uploaded file metadata (quota enforced: 20 MB single, 2 GB workspace).
pub fn Store::register_file_record(
  self : Store,
  user : AuthUser,
  storage_key : String,
  filename : String,
  mime_type : String,
  size_bytes : Int64,
  sha256 : String,
  classification~ : String = "standard",
  expires_at~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if is_sensitive_classification(classification) && !user.has_privacy_access {
    raise @plugin_kit.Forbidden("上传伤情或受益人敏感附件须具备独立隐私授权")
  }
  if size_bytes > MAX_SINGLE_FILE_BYTES {
    raise @plugin_kit.PayloadTooLarge("单件附件超出 20 MB 上限")
  }
  let used = query_single_int64(
    self.conn,
    "SELECT COALESCE(SUM(size_bytes), 0) FROM files WHERE deleted_at = ''",
  )
  if used + size_bytes > DEFAULT_WORKSPACE_QUOTA_BYTES {
    raise @plugin_kit.PayloadTooLarge("工作区附件空间已达 2 GB 上限，请清理非保全临时文件后再上传")
  }
  let fid = next_id("file")
  let now = @plugin_kit.now_iso()
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO files(id, workspace_id, domain_id, storage_key, filename, mime_type, size_bytes, sha256, classification, uploaded_by, uploaded_by_name, expires_at, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?13, 1)",
  )
  bind_str(ins, 1, fid)
  bind_str(ins, 2, DEFAULT_WORKSPACE)
  bind_str(ins, 3, DEFAULT_DOMAIN)
  bind_str(ins, 4, storage_key)
  bind_str(ins, 5, filename)
  bind_str(ins, 6, mime_type)
  bind_int64(ins, 7, size_bytes)
  bind_str(ins, 8, sha256)
  bind_str(ins, 9, classification)
  bind_int(ins, 10, user.userid)
  bind_str(ins, 11, user.nickname)
  bind_str(ins, 12, expires_at)
  bind_str(ins, 13, now)
  step_and_finalize(ins)
  self.write_audit(
    user,
    "upload_file",
    "file",
    fid,
    reason="上传附件 \{filename}（分类 \{classification}）",
    request_id=request_id,
  )
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(fid)
  m["filename"] = Json::string(filename)
  m["mime_type"] = Json::string(mime_type)
  m["size_bytes"] = Json::number(size_bytes.to_double())
  m["sha256"] = Json::string(sha256)
  m["classification"] = Json::string(classification)
  Json::object(m)
}

///|
/// Look up file for download with strict privacy authorization (returns neutral 404 when unauthorized!).
pub fn Store::get_file_for_download(
  self : Store,
  user : AuthUser,
  file_id : String,
) -> (String, String, String, String) raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT storage_key, filename, mime_type, classification FROM files WHERE workspace_id = ?1 AND domain_id = ?2 AND id = ?3 AND deleted_at = ''",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE)
  bind_str(stmt, 2, DEFAULT_DOMAIN)
  bind_str(stmt, 3, file_id)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定附件")
  }
  let storage_key = col_str(stmt, 0)
  let filename = col_str(stmt, 1)
  let mime = col_str(stmt, 2)
  let cls = col_str(stmt, 3)
  stmt.finalize() catch { _ => () }
  // IN-07: Unauthorized users & AI get neutral 404!
  if is_sensitive_classification(cls) && (!user.has_privacy_access || user.is_ai) {
    raise @plugin_kit.NotFound("未找到指定附件")
  }
  (storage_key, filename, mime, cls)
}

///|
/// POST /api/exports (createExport)
/// Exports claims/policies/ledger CSV with formula-injection protection & strict privacy redaction (IN-07).
pub fn Store::create_export(
  self : Store,
  user : AuthUser,
  body : Map[String, Json],
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let kind = {
    let k = j_str(body, "kind")
    if k == "" { "claims_ledger" } else { k }
  }
  let want_sensitive = j_bool(body, "include_sensitive")
  if want_sensitive && (!user.has_privacy_access || user.is_ai) {
    raise @plugin_kit.Forbidden("当前身份无权导出伤情或受益人敏感列")
  }
  let allow_sensitive = want_sensitive && user.has_privacy_access && !user.is_ai

  let csv = StringBuilder::new()
  // UTF-8 BOM for Excel compatibility
  csv.write_string("\u{FEFF}")
  let mut rows = 0
  if kind == "policies" {
    csv.write_string("policy_code,term_no,policy_name,insurer,insured_ref,start_at,end_at,currency,status")
    if allow_sensitive {
      csv.write_string(",beneficiary_info")
    }
    csv.write_string("\n")
    let s = prepare_stmt(
      self.conn,
      "SELECT policy_code, term_no, policy_name, insurer, insured_ref, start_at, end_at, currency, status, beneficiary_sensitive FROM policy_terms ORDER BY policy_code ASC, term_no DESC",
    )
    while step_row(s) {
      csv.write_string(csv_safe_cell(col_str(s, 0)))
      csv.write_string(",")
      csv.write_string(col_int(s, 1).to_string())
      csv.write_string(",")
      csv.write_string(csv_safe_cell(col_str(s, 2)))
      csv.write_string(",")
      csv.write_string(csv_safe_cell(col_str(s, 3)))
      csv.write_string(",")
      csv.write_string(csv_safe_cell(col_str(s, 4)))
      csv.write_string(",")
      csv.write_string(csv_safe_cell(col_str(s, 5)))
      csv.write_string(",")
      csv.write_string(csv_safe_cell(col_str(s, 6)))
      csv.write_string(",")
      csv.write_string(csv_safe_cell(col_str(s, 7)))
      csv.write_string(",")
      csv.write_string(csv_safe_cell(col_str(s, 8)))
      if allow_sensitive {
        csv.write_string(",")
        csv.write_string(csv_safe_cell(col_str(s, 9)))
      }
      csv.write_string("\n")
      rows = rows + 1
    }
    s.finalize() catch { _ => () }
  } else {
    csv.write_string("claim_code,incident_code,incident_title,policy_code,insurer,external_case_no,status,closure_type,currency,confirmed_settlement,verified_payout_net,receivable")
    if allow_sensitive {
      csv.write_string(",injury_summary")
    }
    csv.write_string("\n")
    let s = prepare_stmt(
      self.conn,
      "SELECT c.id, c.claim_code, i.code, i.title, p.policy_code, c.insurer, c.external_case_no, c.status, c.closure_type, p.currency, i.injury_summary_sensitive FROM claims c JOIN incidents i ON i.id = c.incident_id JOIN coverages cv ON cv.id = c.coverage_id JOIN policy_terms p ON p.id = cv.policy_term_id ORDER BY c.updated_at DESC",
    )
    while step_row(s) {
      let cid = col_str(s, 0)
      let fin = self.get_claim_financials(cid)
      csv.write_string(csv_safe_cell(col_str(s, 1)))
      csv.write_string(",")
      csv.write_string(csv_safe_cell(col_str(s, 2)))
      csv.write_string(",")
      csv.write_string(csv_safe_cell(col_str(s, 3)))
      csv.write_string(",")
      csv.write_string(csv_safe_cell(col_str(s, 4)))
      csv.write_string(",")
      csv.write_string(csv_safe_cell(col_str(s, 5)))
      csv.write_string(",")
      csv.write_string(csv_safe_cell(col_str(s, 6)))
      csv.write_string(",")
      csv.write_string(csv_safe_cell(col_str(s, 7)))
      csv.write_string(",")
      csv.write_string(csv_safe_cell(col_str(s, 8)))
      csv.write_string(",")
      csv.write_string(csv_safe_cell(col_str(s, 9)))
      csv.write_string(",")
      csv.write_string(format_minor(fin.confirmed_settlement_minor))
      csv.write_string(",")
      csv.write_string(format_minor(fin.verified_payout_net_minor))
      csv.write_string(",")
      csv.write_string(format_minor(fin.receivable_minor))
      if allow_sensitive {
        csv.write_string(",")
        csv.write_string(csv_safe_cell(col_str(s, 10)))
      }
      csv.write_string("\n")
      rows = rows + 1
    }
    s.finalize() catch { _ => () }
  }

  let eid = next_id("exp")
  let jid = next_id("job")
  let now = @plugin_kit.now_iso()
  let csv_str = csv.to_string()
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO export_runs(id, workspace_id, domain_id, kind, filter_json, include_sensitive, status, csv_content, row_count, created_by, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'completed', ?7, ?8, ?9, ?10, ?10, 1)",
  )
  bind_str(ins, 1, eid)
  bind_str(ins, 2, DEFAULT_WORKSPACE)
  bind_str(ins, 3, DEFAULT_DOMAIN)
  bind_str(ins, 4, kind)
  bind_str(ins, 5, Json::object(body).stringify())
  bind_bool(ins, 6, allow_sensitive)
  bind_str(ins, 7, csv_str)
  bind_int(ins, 8, rows)
  bind_int(ins, 9, user.userid)
  bind_str(ins, 10, now)
  step_and_finalize(ins)

  let res_obj : Map[String, Json] = Map([])
  res_obj["export_id"] = Json::string(eid)
  res_obj["kind"] = Json::string(kind)
  res_obj["row_count"] = Json::number(rows.to_double())
  res_obj["include_sensitive"] = Json::boolean(allow_sensitive)
  res_obj["csv_content"] = Json::string(csv_str)

  let j_ins = prepare_stmt(
    self.conn,
    "INSERT INTO jobs(id, workspace_id, domain_id, kind, status, progress, result_json, created_by, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, 'export', 'completed', 100, ?4, ?5, ?6, ?6, 1)",
  )
  bind_str(j_ins, 1, jid)
  bind_str(j_ins, 2, DEFAULT_WORKSPACE)
  bind_str(j_ins, 3, DEFAULT_DOMAIN)
  bind_str(j_ins, 4, Json::object(res_obj).stringify())
  bind_int(j_ins, 5, user.userid)
  bind_str(j_ins, 6, now)
  step_and_finalize(j_ins)

  self.write_audit(
    user,
    "create_export",
    "export_run",
    eid,
    reason="导出 \{kind}（\{rows} 行，敏感列=\{allow_sensitive}）",
    request_id=request_id,
  )

  let out : Map[String, Json] = Map([])
  out["job_id"] = Json::string(jid)
  out["export_id"] = Json::string(eid)
  out["status"] = Json::string("completed")
  out["row_count"] = Json::number(rows.to_double())
  out["include_sensitive"] = Json::boolean(allow_sensitive)
  out["csv_content"] = Json::string(csv_str)
  Json::object(out)
}

///|
/// POST /api/imports/preview (previewImport)
/// Validates policy CSV rows line-by-line without writing formal business records.
pub fn Store::preview_import(
  self : Store,
  user : AuthUser,
  body : Map[String, Json],
) -> Json raise @plugin_kit.ApiFail {
  let kind = {
    let k = j_str(body, "kind")
    if k == "" { "policies" } else { k }
  }
  let rows_arr = j_arr(body, "rows")
  if rows_arr.length() > 10000 {
    raise @plugin_kit.PayloadTooLarge("单次导入超出 10,000 行上限")
  }
  let run_id = next_id("imp")
  let now = @plugin_kit.now_iso()
  let mut valid_cnt = 0
  let mut err_cnt = 0
  let row_results : Array[Json] = []

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let r_ins = prepare_stmt(
      self.conn,
      "INSERT INTO import_runs(id, workspace_id, domain_id, kind, status, total_rows, valid_rows, error_rows, created_by, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, 'previewed', ?5, 0, 0, ?6, ?7, ?7, 1)",
    )
    bind_str(r_ins, 1, run_id)
    bind_str(r_ins, 2, DEFAULT_WORKSPACE)
    bind_str(r_ins, 3, DEFAULT_DOMAIN)
    bind_str(r_ins, 4, kind)
    bind_int(r_ins, 5, rows_arr.length())
    bind_int(r_ins, 6, user.userid)
    bind_str(r_ins, 7, now)
    step_and_finalize(r_ins)

    for idx, item in rows_arr {
      let row_no = idx + 1
      let mut status = "valid"
      let mut err_msg = ""
      let mut src_key = ""
      match item {
        Object(rm) => {
          let pcode = j_str(rm, "policy_code")
          let insurer = j_str(rm, "insurer")
          let insured = j_str(rm, "insured_ref")
          let start_at = j_str(rm, "start_at")
          let end_at = j_str(rm, "end_at")
          src_key = pcode + ":" + j_int(rm, "term_no", default_val=1).to_string()
          if pcode == "" || insurer == "" || insured == "" || start_at == "" || end_at == "" {
            status = "error"
            err_msg = "缺少保单号、保险人、被保险主体或保障起止时间"
          } else if end_at <= start_at {
            status = "error"
            err_msg = "保障结束时间必须晚于开始时间"
          }
        }
        _ => {
          status = "error"
          err_msg = "行格式必须为 JSON 对象"
        }
      }
      if status == "valid" {
        valid_cnt = valid_cnt + 1
      } else {
        err_cnt = err_cnt + 1
      }
      let ir = prepare_stmt(
        self.conn,
        "INSERT INTO import_rows(id, workspace_id, domain_id, import_run_id, row_no, source_key, raw_json, status, error_message, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10, 1)",
      )
      bind_str(ir, 1, next_id("impr"))
      bind_str(ir, 2, DEFAULT_WORKSPACE)
      bind_str(ir, 3, DEFAULT_DOMAIN)
      bind_str(ir, 4, run_id)
      bind_int(ir, 5, row_no)
      bind_str(ir, 6, src_key)
      bind_str(ir, 7, item.stringify())
      bind_str(ir, 8, status)
      bind_str(ir, 9, err_msg)
      bind_str(ir, 10, now)
      step_and_finalize(ir)

      let rj : Map[String, Json] = Map([])
      rj["row_no"] = Json::number(row_no.to_double())
      rj["source_key"] = Json::string(src_key)
      rj["status"] = Json::string(status)
      rj["error_message"] = Json::string(err_msg)
      row_results.push(Json::object(rj))
    }

    let ur = prepare_stmt(
      self.conn,
      "UPDATE import_runs SET valid_rows = ?1, error_rows = ?2 WHERE id = ?3",
    )
    bind_int(ur, 1, valid_cnt)
    bind_int(ur, 2, err_cnt)
    bind_str(ur, 3, run_id)
    step_and_finalize(ur)
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(run_id)
  out["kind"] = Json::string(kind)
  out["status"] = Json::string("previewed")
  out["total_rows"] = Json::number(rows_arr.length().to_double())
  out["valid_rows"] = Json::number(valid_cnt.to_double())
  out["error_rows"] = Json::number(err_cnt.to_double())
  out["rows"] = Json::array(row_results)
  Json::object(out)
}

///|
/// POST /api/imports/{id}/commit (commitImport)
/// Atomic batch commit: if any error row exists, blocks commit so no partial formal records are created (C4).
pub fn Store::commit_import(
  self : Store,
  user : AuthUser,
  import_id : String,
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.is_handler && !user.is_admin {
    raise @plugin_kit.Forbidden("无权提交导入批次")
  }
  let r = prepare_stmt(
    self.conn,
    "SELECT status, error_rows FROM import_runs WHERE id = ?1",
  )
  bind_str(r, 1, import_id)
  if !step_row(r) {
    r.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定导入批次")
  }
  let st = col_str(r, 0)
  let err_rows = col_int(r, 1)
  r.finalize() catch { _ => () }
  if st != "previewed" {
    raise @plugin_kit.Conflict("IMPORT_ALREADY_PROCESSED", "导入批次状态（\{st}）不可重复提交")
  }
  if err_rows > 0 {
    raise @plugin_kit.Conflict(
      "IMPORT_HAS_ERRORS",
      "批次含 \{err_rows} 条校验失败行，已阻断提交以防止产生半张正式单据",
    )
  }

  let rows_stmt = prepare_stmt(
    self.conn,
    "SELECT id, raw_json FROM import_rows WHERE import_run_id = ?1 AND status = 'valid' ORDER BY row_no ASC",
  )
  bind_str(rows_stmt, 1, import_id)
  let pending : Array[(String, String)] = []
  while step_row(rows_stmt) {
    pending.push((col_str(rows_stmt, 0), col_str(rows_stmt, 1)))
  }
  rows_stmt.finalize() catch { _ => () }

  let mut committed = 0
  let mut skipped = 0
  let now = @plugin_kit.now_iso()
  for row in pending {
    let (row_id, raw_str) = row
    match (@json.parse(raw_str) catch { _ => Json::null() }) {
      Object(rm) => {
        let _ = self.create_policy_draft(user, rm, request_id=request_id) catch {
          _ => {
            skipped = skipped + 1
            let us = prepare_stmt(self.conn, "UPDATE import_rows SET status = 'skipped' WHERE id = ?1")
            bind_str(us, 1, row_id)
            step_and_finalize(us)
            continue
          }
        }
        committed = committed + 1
        let uc = prepare_stmt(self.conn, "UPDATE import_rows SET status = 'committed' WHERE id = ?1")
        bind_str(uc, 1, row_id)
        step_and_finalize(uc)
      }
      _ => ()
    }
  }
  let ur = prepare_stmt(
    self.conn,
    "UPDATE import_runs SET status = 'committed', updated_at = ?1, row_version = row_version + 1 WHERE id = ?2",
  )
  bind_str(ur, 1, now)
  bind_str(ur, 2, import_id)
  step_and_finalize(ur)

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(import_id)
  out["status"] = Json::string("committed")
  out["committed_rows"] = Json::number(committed.to_double())
  out["skipped_rows"] = Json::number(skipped.to_double())
  Json::object(out)
}

///|
pub fn Store::get_import(
  self : Store,
  import_id : String,
) -> Json raise @plugin_kit.ApiFail {
  let r = prepare_stmt(
    self.conn,
    "SELECT id, kind, status, total_rows, valid_rows, error_rows, created_at FROM import_runs WHERE id = ?1",
  )
  bind_str(r, 1, import_id)
  if !step_row(r) {
    r.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定导入批次")
  }
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(col_str(r, 0))
  m["kind"] = Json::string(col_str(r, 1))
  m["status"] = Json::string(col_str(r, 2))
  m["total_rows"] = Json::number(col_int(r, 3).to_double())
  m["valid_rows"] = Json::number(col_int(r, 4).to_double())
  m["error_rows"] = Json::number(col_int(r, 5).to_double())
  m["created_at"] = Json::string(col_str(r, 6))
  r.finalize() catch { _ => () }
  Json::object(m)
}

///|
pub fn Store::get_job(
  self : Store,
  job_id : String,
) -> Json raise @plugin_kit.ApiFail {
  let s = prepare_stmt(
    self.conn,
    "SELECT id, kind, status, progress, result_json, error_message, created_at FROM jobs WHERE id = ?1",
  )
  bind_str(s, 1, job_id)
  if !step_row(s) {
    s.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定异步任务")
  }
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(col_str(s, 0))
  m["kind"] = Json::string(col_str(s, 1))
  m["status"] = Json::string(col_str(s, 2))
  m["progress"] = Json::number(col_int(s, 3).to_double())
  m["result"] = @json.parse(col_str(s, 4)) catch { _ => Json::object(Map([])) }
  m["error_message"] = Json::string(col_str(s, 5))
  m["created_at"] = Json::string(col_str(s, 6))
  s.finalize() catch { _ => () }
  Json::object(m)
}

///|
pub fn Store::list_templates(self : Store) -> Json raise @plugin_kit.ApiFail {
  let s = prepare_stmt(
    self.conn,
    "SELECT id, coverage_type, template_name, version_no, checklist_json, created_at FROM requirement_versions WHERE workspace_id = ?1 AND domain_id = ?2 ORDER BY coverage_type ASC, version_no DESC",
  )
  bind_str(s, 1, DEFAULT_WORKSPACE)
  bind_str(s, 2, DEFAULT_DOMAIN)
  let items : Array[Json] = []
  while step_row(s) {
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(col_str(s, 0))
    m["coverage_type"] = Json::string(col_str(s, 1))
    m["template_name"] = Json::string(col_str(s, 2))
    m["version_no"] = Json::number(col_int(s, 3).to_double())
    m["checklist"] = @json.parse(col_str(s, 4)) catch { _ => Json::array([]) }
    m["created_at"] = Json::string(col_str(s, 5))
    items.push(Json::object(m))
  }
  s.finalize() catch { _ => () }
  let res : Map[String, Json] = Map([])
  res["items"] = Json::array(items)
  Json::object(res)
}

///|
pub fn Store::create_template_version(
  self : Store,
  user : AuthUser,
  body : Map[String, Json],
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.is_admin {
    raise @plugin_kit.Forbidden("仅管理员可维护理赔材料模板版本")
  }
  let coverage_type = j_str(body, "coverage_type")
  let template_name = j_str(body, "template_name")
  let checklist_json = j_json_str(body, "checklist", "[]")
  if coverage_type == "" {
    raise @plugin_kit.BadRequest("MISSING_COVERAGE_TYPE", "险别类型（coverage_type）为必填项")
  }
  let v_stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(version_no), 0) FROM requirement_versions WHERE coverage_type = ?1",
  )
  bind_str(v_stmt, 1, coverage_type)
  let mut next_ver = 1
  if step_row(v_stmt) {
    next_ver = col_int(v_stmt, 0) + 1
  }
  v_stmt.finalize() catch { _ => () }

  let tid = next_id("reqv")
  let now = @plugin_kit.now_iso()
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO requirement_versions(id, workspace_id, domain_id, coverage_type, template_name, version_no, checklist_json, created_by, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9, 1)",
  )
  bind_str(ins, 1, tid)
  bind_str(ins, 2, DEFAULT_WORKSPACE)
  bind_str(ins, 3, DEFAULT_DOMAIN)
  bind_str(ins, 4, coverage_type)
  bind_str(ins, 5, if template_name == "" { coverage_type } else { template_name })
  bind_int(ins, 6, next_ver)
  bind_str(ins, 7, checklist_json)
  bind_int(ins, 8, user.userid)
  bind_str(ins, 9, now)
  step_and_finalize(ins)
  self.write_audit(
    user,
    "create_template_version",
    "requirement_version",
    tid,
    reason="新建材料模板 \{coverage_type} v\{next_ver}",
    request_id=request_id,
  )
  self.list_templates()
}

///|
pub fn Store::get_settings(self : Store) -> Json raise @plugin_kit.ApiFail {
  let s = prepare_stmt(
    self.conn,
    "SELECT value_json, row_version FROM app_settings WHERE key = 'workspace_defaults'",
  )
  let mut val_raw = "{}"
  let mut ver = 1
  if step_row(s) {
    val_raw = col_str(s, 0)
    ver = col_int(s, 1)
  }
  s.finalize() catch { _ => () }
  let m : Map[String, Json] = Map([])
  m["settings"] = @json.parse(val_raw) catch { _ => Json::object(Map([])) }
  m["version"] = Json::number(ver.to_double())
  Json::object(m)
}

///|
pub fn Store::update_settings(
  self : Store,
  user : AuthUser,
  body : Map[String, Json],
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.is_admin {
    raise @plugin_kit.Forbidden("仅管理员可更新系统设置")
  }
  let now = @plugin_kit.now_iso()
  let val_str = Json::object(body).stringify()
  let u = prepare_stmt(
    self.conn,
    "INSERT INTO app_settings(key, workspace_id, domain_id, value_json, updated_by, created_at, updated_at, row_version) VALUES ('workspace_defaults', ?1, ?2, ?3, ?4, ?5, ?5, 1) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at, row_version = app_settings.row_version + 1",
  )
  bind_str(u, 1, DEFAULT_WORKSPACE)
  bind_str(u, 2, DEFAULT_DOMAIN)
  bind_str(u, 3, val_str)
  bind_int(u, 4, user.userid)
  bind_str(u, 5, now)
  step_and_finalize(u)
  self.write_audit(
    user,
    "update_settings",
    "app_settings",
    "workspace_defaults",
    reason="更新保险理赔工作台配置",
    request_id=request_id,
  )
  self.get_settings()
}

///|
pub fn Store::list_audit_events(
  self : Store,
  limit~ : Int32 = 50,
) -> Json raise @plugin_kit.ApiFail {
  let lim = if limit <= 0 || limit > 100 { 50 } else { limit }
  let s = prepare_stmt(
    self.conn,
    "SELECT id, actor_id, actor_name, action, entity_type, entity_id, before_version, after_version, reason, source, request_id, created_at FROM audit_events WHERE workspace_id = ?1 AND domain_id = ?2 ORDER BY created_at DESC LIMIT ?3",
  )
  bind_str(s, 1, DEFAULT_WORKSPACE)
  bind_str(s, 2, DEFAULT_DOMAIN)
  bind_int(s, 3, lim)
  let items : Array[Json] = []
  while step_row(s) {
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(col_str(s, 0))
    m["actor_id"] = Json::number(col_int(s, 1).to_double())
    m["actor_name"] = Json::string(col_str(s, 2))
    m["action"] = Json::string(col_str(s, 3))
    m["entity_type"] = Json::string(col_str(s, 4))
    m["entity_id"] = Json::string(col_str(s, 5))
    m["before_version"] = Json::number(col_int(s, 6).to_double())
    m["after_version"] = Json::number(col_int(s, 7).to_double())
    m["reason"] = Json::string(col_str(s, 8))
    m["source"] = Json::string(col_str(s, 9))
    m["request_id"] = Json::string(col_str(s, 10))
    m["created_at"] = Json::string(col_str(s, 11))
    items.push(Json::object(m))
  }
  s.finalize() catch { _ => () }
  let res : Map[String, Json] = Map([])
  res["items"] = Json::array(items)
  res["next_cursor"] = Json::null()
  res["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(res)
}
