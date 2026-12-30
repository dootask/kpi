///|
/// Golden Samples (Seal + Dual-Approval Unseal), Internal Loans (`unit_claims` Atomic Lock,
/// Extend, Per-Unit Return -> Quarantine on Damage), Customer Returns, Independent Dispositions,
/// Sample Room Inventory Counts, Conservation Metrics, History Reconstruction, Overdue Dedupe Sweep,
/// and C5 Common Endpoints (Audit, Settings, Templates, Imports, Exports, Files, Jobs, Task Links).

///|
pub fn Store::list_golden_samples(
  self : Store,
  status~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT g.id, g.unit_id, g.spec_version_id, g.confirmation_id, g.seal_no, g.seal_photo,
      #|       g.custodian_id, g.custodian_name, g.usable_scope, g.retain_until, g.status, g.replaces_id,
      #|       g.unseal_requested_by, g.unseal_requested_by_name, g.unseal_purpose, g.unseal_target_state,
      #|       g.unseal_reviewed_by, g.unseal_reviewed_by_name, g.unseal_reviewed_at, g.unseal_decision, g.unseal_note,
      #|       g.row_version, g.created_at, g.updated_at,
      #|       u.unit_code, u.custody_status, COALESCE(l.code, ''),
      #|       v.rev_label, r.code, r.title, r.customer_name, c.result
      #|FROM golden_samples g
      #|JOIN sample_units u ON g.unit_id = u.id
      #|LEFT JOIN sample_locations l ON u.location_id = l.id
      #|JOIN sample_spec_versions v ON g.spec_version_id = v.id
      #|JOIN sample_requests r ON v.request_id = r.id
      #|JOIN customer_confirmations c ON g.confirmation_id = c.id
      #|WHERE g.workspace_id = ? AND g.domain_id = ?
      #|ORDER BY g.created_at DESC
    ),
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  let items : Array[Json] = []
  while step_row(stmt) {
    let st_val = col_str(stmt, 10)
    if status != "" && status != "all" && st_val != status {
      continue
    }
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(col_str(stmt, 0))
    m["unit_id"] = Json::string(col_str(stmt, 1))
    m["spec_version_id"] = Json::string(col_str(stmt, 2))
    m["confirmation_id"] = Json::string(col_str(stmt, 3))
    m["seal_no"] = Json::string(col_str(stmt, 4))
    m["seal_photo"] = Json::string(col_str(stmt, 5))
    m["custodian_id"] = Json::number(col_int(stmt, 6).to_double())
    m["custodian_name"] = Json::string(col_str(stmt, 7))
    m["usable_scope"] = Json::string(col_str(stmt, 8))
    m["retain_until"] = Json::string(col_str(stmt, 9))
    m["status"] = Json::string(st_val)
    m["replaces_id"] = Json::string(col_str(stmt, 11))
    m["unseal_requested_by"] = Json::number(col_int(stmt, 12).to_double())
    m["unseal_requested_by_name"] = Json::string(col_str(stmt, 13))
    m["unseal_purpose"] = Json::string(col_str(stmt, 14))
    m["unseal_target_state"] = Json::string(col_str(stmt, 15))
    m["unseal_reviewed_by"] = Json::number(col_int(stmt, 16).to_double())
    m["unseal_reviewed_by_name"] = Json::string(col_str(stmt, 17))
    m["unseal_reviewed_at"] = Json::string(col_str(stmt, 18))
    m["unseal_decision"] = Json::string(col_str(stmt, 19))
    m["unseal_note"] = Json::string(col_str(stmt, 20))
    m["version"] = Json::number(col_int(stmt, 21).to_double())
    m["created_at"] = Json::string(col_str(stmt, 22))
    m["updated_at"] = Json::string(col_str(stmt, 23))
    m["unit_code"] = Json::string(col_str(stmt, 24))
    m["unit_custody_status"] = Json::string(col_str(stmt, 25))
    m["location_code"] = Json::string(col_str(stmt, 26))
    m["rev_label"] = Json::string(col_str(stmt, 27))
    m["request_code"] = Json::string(col_str(stmt, 28))
    m["request_title"] = Json::string(col_str(stmt, 29))
    m["customer_name"] = Json::string(col_str(stmt, 30))
    m["confirmation_result"] = Json::string(col_str(stmt, 31))
    items.push(Json::object(m))
  }
  stmt.finalize() catch { _ => () }

  let out : Map[String, Json] = Map([])
  out["items"] = Json::array(items)
  out["next_cursor"] = Json::string("")
  out["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(out)
}

///|
/// Seal a golden sample (SA-01, SA-03):
/// - Confirmation MUST be `accepted` (unconditional! `accepted_with_conditions` and `rejected` are FORBIDDEN)
/// - Confirmation `spec_version_id` MUST match the unit's `spec_version_id` (Rev A confirmation cannot seal Rev B!)
/// - Unit MUST be `available`, `condition == 'good'`, and not claimed
pub fn Store::seal_golden_sample(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_human(user, "seal_golden_sample")
  if !(user.is_admin || user.is_custodian || user.is_approver) {
    raise @plugin_kit.Forbidden("当前账号无权执行封金样操作")
  }
  let unit_id = j_str(body, "unit_id")
  let confirmation_id = j_str(body, "confirmation_id")
  let seal_no = j_str(body, "seal_no").to_upper()
  let seal_photo = j_str(body, "seal_photo", def="SEAL-PHOTO-MANUAL")
  let usable_scope = j_str(body, "usable_scope", def="大货生产对色与质检基准")
  let retain_until = j_str(
    body,
    "retain_until",
    def=@plugin_kit.format_date_utc(@plugin_kit.now_sec() + 365L * 86400L),
  )
  let replaces_id = j_str(body, "replaces_id")
  let location_id = j_str(body, "location_id", def="loc_cab_a1")

  if unit_id == "" || confirmation_id == "" || seal_no == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_SEAL_FIELDS",
      "实物 ID、无条件确认记录 ID 与封样编号均为必填项",
    )
  }

  let digest = sha256_str(
    "seal|\{unit_id}|\{confirmation_id}|\{seal_no}|\{retain_until}",
  )
  match self.check_idempotency("seal_golden_sample", idem_key, digest) {
    Some(cached) => return cached
    None => ()
  }

  let gs_id = next_id("gs")
  let now = @plugin_kit.now_iso()
  let mut unit_spec_id = ""

  self.with_tx(fn() {
    // 1. Validate unit
    let u_stmt = prepare_stmt(
      self.conn,
      "SELECT unit_code, spec_version_id, custody_status, condition, sealed, current_holder_name, row_version FROM sample_units WHERE id = ? AND workspace_id = ? AND domain_id = ?",
    )
    bind_str(u_stmt, 1, unit_id)
    bind_str(u_stmt, 2, DEFAULT_WORKSPACE_ID)
    bind_str(u_stmt, 3, DEFAULT_DOMAIN_ID)
    if !step_row(u_stmt) {
      u_stmt.finalize() catch { _ => () }
      raise @plugin_kit.NotFound("未找到实物")
    }
    let ucode = col_str(u_stmt, 0)
    unit_spec_id = col_str(u_stmt, 1)
    let cst = col_str(u_stmt, 2)
    let cond = col_str(u_stmt, 3)
    let sealed = col_bool(u_stmt, 4)
    let old_holder = col_str(u_stmt, 5)
    let uver = col_int(u_stmt, 6)
    u_stmt.finalize() catch { _ => () }

    if sealed || cst == "sealed" {
      raise @plugin_kit.Conflict("ALREADY_SEALED", "实物 \{ucode} 已封金样")
    }
    if cst != "available" {
      raise @plugin_kit.Conflict(
        "UNIT_NOT_AVAILABLE",
        "仅在库可用（available）实物可封金样，当前为 \{cst}",
      )
    }
    if cond != "good" {
      raise @plugin_kit.Conflict(
        "UNIT_CONDITION_NOT_GOOD",
        "实物品相为 \{cond}，仅验收合格完好实物可封金样",
      )
    }

    // Check no active claim
    let c_chk = prepare_stmt(
      self.conn,
      "SELECT claim_type FROM unit_claims WHERE unit_id = ?",
    )
    bind_str(c_chk, 1, unit_id)
    if step_row(c_chk) {
      c_chk.finalize() catch { _ => () }
      raise @plugin_kit.Conflict("UNIT_CLAIMED", "实物 \{ucode} 存在未结寄样或借样占用")
    }
    c_chk.finalize() catch { _ => () }

    // 2. Validate confirmation (MUST be unconditional accepted AND exact same spec_version_id!)
    let cf_stmt = prepare_stmt(
      self.conn,
      "SELECT spec_version_id, result FROM customer_confirmations WHERE id = ? AND workspace_id = ? AND domain_id = ?",
    )
    bind_str(cf_stmt, 1, confirmation_id)
    bind_str(cf_stmt, 2, DEFAULT_WORKSPACE_ID)
    bind_str(cf_stmt, 3, DEFAULT_DOMAIN_ID)
    if !step_row(cf_stmt) {
      cf_stmt.finalize() catch { _ => () }
      raise @plugin_kit.NotFound("未找到客户确认记录")
    }
    let cf_spec_id = col_str(cf_stmt, 0)
    let cf_result = col_str(cf_stmt, 1)
    cf_stmt.finalize() catch { _ => () }

    if cf_spec_id != unit_spec_id {
      raise @plugin_kit.Conflict(
        "SPEC_VERSION_MISMATCH",
        "客户确认记录所属技术版次与该实物版次不一致，历史版次确认不可用于封存新版金样",
      )
    }
    if cf_result != "accepted" {
      raise @plugin_kit.Conflict(
        "UNCONDITIONAL_CONFIRMATION_REQUIRED",
        "仅客户无条件接受（accepted）的确认记录具备封金样资格，当前结论为 \{cf_result}",
      )
    }

    // Resolve location (keep existing if loc_cab_a1 missing)
    let loc_chk = prepare_stmt(
      self.conn,
      "SELECT id FROM sample_locations WHERE id = ?",
    )
    bind_str(loc_chk, 1, location_id)
    let mut target_loc = ""
    if step_row(loc_chk) {
      target_loc = col_str(loc_chk, 0)
    }
    loc_chk.finalize() catch { _ => () }

    // 3. Insert golden_samples & update sample_units -> sealed
    let st_g = prepare_stmt(
      self.conn,
      "INSERT INTO golden_samples (id, workspace_id, domain_id, unit_id, spec_version_id, confirmation_id, seal_no, seal_photo, custodian_id, custodian_name, usable_scope, retain_until, status, replaces_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st_g, 1, gs_id)
    bind_str(st_g, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_g, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_g, 4, unit_id)
    bind_str(st_g, 5, unit_spec_id)
    bind_str(st_g, 6, confirmation_id)
    bind_str(st_g, 7, seal_no)
    bind_str(st_g, 8, seal_photo)
    bind_int(st_g, 9, user.userid)
    bind_str(st_g, 10, user.nickname)
    bind_str(st_g, 11, usable_scope)
    bind_str(st_g, 12, retain_until)
    bind_str(st_g, 13, "sealed")
    bind_str(st_g, 14, replaces_id)
    bind_str(st_g, 15, now)
    bind_str(st_g, 16, now)
    let _ = st_g.step() catch {
      _ => {
        st_g.finalize() catch { _ => () }
        raise @plugin_kit.Conflict("DUPLICATE_SEAL_NO", "封样编号 \{seal_no} 已存在")
      }
    }
    st_g.finalize() catch { _ => () }

    if replaces_id != "" {
      let up_old = prepare_stmt(
        self.conn,
        "UPDATE golden_samples SET status = 'replaced', updated_at = ?, row_version = row_version + 1 WHERE id = ?",
      )
      bind_str(up_old, 1, now)
      bind_str(up_old, 2, replaces_id)
      step_and_finalize(up_old)
    }

    if target_loc != "" {
      let up_u = prepare_stmt(
        self.conn,
        "UPDATE sample_units SET custody_status = 'sealed', sealed = 1, location_id = ?, current_holder_id = ?, current_holder_name = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
      )
      bind_str(up_u, 1, target_loc)
      bind_int(up_u, 2, user.userid)
      bind_str(up_u, 3, user.nickname)
      bind_str(up_u, 4, now)
      bind_str(up_u, 5, unit_id)
      bind_int(up_u, 6, uver)
      step_and_finalize(up_u)
    } else {
      let up_u = prepare_stmt(
        self.conn,
        "UPDATE sample_units SET custody_status = 'sealed', sealed = 1, current_holder_id = ?, current_holder_name = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
      )
      bind_int(up_u, 1, user.userid)
      bind_str(up_u, 2, user.nickname)
      bind_str(up_u, 3, now)
      bind_str(up_u, 4, unit_id)
      bind_int(up_u, 5, uver)
      step_and_finalize(up_u)
    }
    if changes_count(self.conn) == 0 {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "实物封样并发冲突")
    }

    self.record_custody_event(
      unit_id,
      "golden:seal:\{gs_id}",
      "available",
      "sealed",
      old_holder,
      user.nickname,
      "依据确认单 \{confirmation_id} 封金样 \{seal_no}",
      user.userid,
      user.nickname,
    )

    self.record_audit(
      user.userid,
      user.nickname,
      "seal_golden_sample",
      "golden_sample",
      gs_id,
      reason="封样编号 \{seal_no}",
      request_id~,
    )
  })

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(gs_id)
  out["unit_id"] = Json::string(unit_id)
  out["spec_version_id"] = Json::string(unit_spec_id)
  out["confirmation_id"] = Json::string(confirmation_id)
  out["seal_no"] = Json::string(seal_no)
  out["status"] = Json::string("sealed")
  out["version"] = Json::number(1.0)
  let res = Json::object(out)
  self.save_idempotency("seal_golden_sample", idem_key, digest, 201, res)
  res
}

///|
/// Request unseal of a sealed golden sample (Step 1 of dual-approval governance, SA-03).
pub fn Store::request_golden_unseal(
  self : Store,
  gs_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_custody_writer(user, "request_golden_sample_unseal")
  let purpose = j_str(body, "purpose")
  let target_state = j_str(body, "target_state", def="available")
  if purpose == "" {
    raise @plugin_kit.BadRequest("MISSING_PURPOSE", "申请解封必须填写用途与拟去向")
  }
  if target_state != "available" && target_state != "replaced" {
    raise @plugin_kit.BadRequest(
      "INVALID_TARGET_STATE",
      "解封拟去向仅支持 available 或 replaced",
    )
  }
  let digest = sha256_str("unseal_req|\{gs_id}|\{purpose}|\{target_state}")
  match self.check_idempotency("request_golden_unseal", idem_key, digest) {
    Some(cached) => return cached
    None => ()
  }

  let st = prepare_stmt(
    self.conn,
    "SELECT status, row_version FROM golden_samples WHERE id = ? AND workspace_id = ? AND domain_id = ?",
  )
  bind_str(st, 1, gs_id)
  bind_str(st, 2, DEFAULT_WORKSPACE_ID)
  bind_str(st, 3, DEFAULT_DOMAIN_ID)
  if !step_row(st) {
    st.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到金样记录")
  }
  let status = col_str(st, 0)
  let row_ver = col_int(st, 1)
  st.finalize() catch { _ => () }
  if status != "sealed" {
    raise @plugin_kit.Conflict("NOT_SEALED", "仅在封状态金样可发起解封申请")
  }
  let now = @plugin_kit.now_iso()
  self.with_tx(fn() {
    let up = prepare_stmt(
      self.conn,
      "UPDATE golden_samples SET status = 'unseal_requested', unseal_requested_by = ?, unseal_requested_by_name = ?, unseal_purpose = ?, unseal_target_state = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
    )
    bind_int(up, 1, user.userid)
    bind_str(up, 2, user.nickname)
    bind_str(up, 3, purpose)
    bind_str(up, 4, target_state)
    bind_str(up, 5, now)
    bind_str(up, 6, gs_id)
    bind_int(up, 7, row_ver)
    step_and_finalize(up)

    self.record_audit(
      user.userid,
      user.nickname,
      "request_golden_unseal",
      "golden_sample",
      gs_id,
      before_version=row_ver,
      after_version=row_ver + 1,
      reason=purpose,
      request_id~,
    )
  })
  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(gs_id)
  out["status"] = Json::string("unseal_requested")
  out["unseal_requested_by"] = Json::number(user.userid.to_double())
  out["version"] = Json::number((row_ver + 1).to_double())
  let res = Json::object(out)
  self.save_idempotency("request_golden_unseal", idem_key, digest, 200, res)
  res
}

///|
/// Independent dual-approval review of golden sample unseal (Step 2, SA-03):
/// Reviewer MUST NOT equal requester!
pub fn Store::review_golden_unseal(
  self : Store,
  gs_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_governance_approver(user, "review_golden_sample_unseal")
  let decision = j_str(body, "decision")
  let note = j_str(body, "note")
  if decision != "approve" && decision != "reject" {
    raise @plugin_kit.BadRequest(
      "INVALID_DECISION",
      "审批结论仅支持 approve 或 reject",
    )
  }
  let digest = sha256_str("unseal_rev|\{gs_id}|\{decision}|\{note}")
  match self.check_idempotency("review_golden_unseal", idem_key, digest) {
    Some(cached) => return cached
    None => ()
  }

  let st = prepare_stmt(
    self.conn,
    "SELECT unit_id, seal_no, status, unseal_requested_by, unseal_target_state, custodian_name, row_version FROM golden_samples WHERE id = ? AND workspace_id = ? AND domain_id = ?",
  )
  bind_str(st, 1, gs_id)
  bind_str(st, 2, DEFAULT_WORKSPACE_ID)
  bind_str(st, 3, DEFAULT_DOMAIN_ID)
  if !step_row(st) {
    st.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到金样记录")
  }
  let unit_id = col_str(st, 0)
  let seal_no = col_str(st, 1)
  let status = col_str(st, 2)
  let req_by = col_int(st, 3)
  let target_st = col_str(st, 4)
  let custodian_name = col_str(st, 5)
  let row_ver = col_int(st, 6)
  st.finalize() catch { _ => () }

  if status != "unseal_requested" {
    raise @plugin_kit.Conflict("NO_PENDING_UNSEAL", "当前金样无待审批的解封申请")
  }
  if req_by == user.userid {
    raise @plugin_kit.Forbidden(
      "SELF_APPROVAL_FORBIDDEN",
    )
  }

  let now = @plugin_kit.now_iso()
  let next_gs_status = if decision == "approve" {
    if target_st == "replaced" {
      "replaced"
    } else {
      "unsealed"
    }
  } else {
    "sealed"
  }

  self.with_tx(fn() {
    let up = prepare_stmt(
      self.conn,
      "UPDATE golden_samples SET status = ?, unseal_reviewed_by = ?, unseal_reviewed_by_name = ?, unseal_reviewed_at = ?, unseal_decision = ?, unseal_note = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
    )
    bind_str(up, 1, next_gs_status)
    bind_int(up, 2, user.userid)
    bind_str(up, 3, user.nickname)
    bind_str(up, 4, now)
    bind_str(up, 5, decision)
    bind_str(up, 6, note)
    bind_str(up, 7, now)
    bind_str(up, 8, gs_id)
    bind_int(up, 9, row_ver)
    step_and_finalize(up)

    if decision == "approve" {
      let up_u = prepare_stmt(
        self.conn,
        "UPDATE sample_units SET custody_status = 'available', sealed = 0, updated_at = ?, row_version = row_version + 1 WHERE id = ?",
      )
      bind_str(up_u, 1, now)
      bind_str(up_u, 2, unit_id)
      step_and_finalize(up_u)

      self.record_custody_event(
        unit_id,
        "golden:unseal:\{gs_id}:\{row_ver}",
        "sealed",
        "available",
        custodian_name,
        custodian_name,
        "独立审批通过解封金样 \{seal_no}：\{note}",
        user.userid,
        user.nickname,
      )
    }

    self.record_audit(
      user.userid,
      user.nickname,
      "review_golden_unseal",
      "golden_sample",
      gs_id,
      before_version=row_ver,
      after_version=row_ver + 1,
      reason="\{decision}: \{note}",
      request_id~,
    )
  })

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(gs_id)
  out["unit_id"] = Json::string(unit_id)
  out["status"] = Json::string(next_gs_status)
  out["decision"] = Json::string(decision)
  out["version"] = Json::number((row_ver + 1).to_double())
  let res = Json::object(out)
  self.save_idempotency("review_golden_unseal", idem_key, digest, 200, res)
  res
}

///|
pub fn Store::list_sample_loans(
  self : Store,
  status~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, borrower_id, borrower_name, custodian_id, custodian_name, due_on, purpose, status, row_version, created_at, updated_at FROM sample_loans WHERE workspace_id = ? AND domain_id = ? ORDER BY updated_at DESC, id DESC",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  let items : Array[Json] = []
  while step_row(stmt) {
    let lid = col_str(stmt, 0)
    let st_val = col_str(stmt, 8)
    if status != "" && status != "all" && st_val != status {
      continue
    }
    let lu_stmt = prepare_stmt(
      self.conn,
      "SELECT lu.unit_id, u.unit_code, u.custody_status, lu.returned_at, lu.condition_after, lu.return_notes, r.code, r.title, v.rev_label FROM loan_units lu JOIN sample_units u ON lu.unit_id = u.id JOIN sample_spec_versions v ON u.spec_version_id = v.id JOIN sample_requests r ON v.request_id = r.id WHERE lu.loan_id = ? ORDER BY u.unit_code ASC",
    )
    bind_str(lu_stmt, 1, lid)
    let lunits : Array[Json] = []
    while step_row(lu_stmt) {
      let um : Map[String, Json] = Map([])
      um["unit_id"] = Json::string(col_str(lu_stmt, 0))
      um["unit_code"] = Json::string(col_str(lu_stmt, 1))
      um["custody_status"] = Json::string(col_str(lu_stmt, 2))
      um["returned_at"] = Json::string(col_str(lu_stmt, 3))
      um["condition_after"] = Json::string(col_str(lu_stmt, 4))
      um["return_notes"] = Json::string(col_str(lu_stmt, 5))
      um["request_code"] = Json::string(col_str(lu_stmt, 6))
      um["request_title"] = Json::string(col_str(lu_stmt, 7))
      um["rev_label"] = Json::string(col_str(lu_stmt, 8))
      lunits.push(Json::object(um))
    }
    lu_stmt.finalize() catch { _ => () }

    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(lid)
    m["code"] = Json::string(col_str(stmt, 1))
    m["borrower_id"] = Json::number(col_int(stmt, 2).to_double())
    m["borrower_name"] = Json::string(col_str(stmt, 3))
    m["custodian_id"] = Json::number(col_int(stmt, 4).to_double())
    m["custodian_name"] = Json::string(col_str(stmt, 5))
    m["due_on"] = Json::string(col_str(stmt, 6))
    m["purpose"] = Json::string(col_str(stmt, 7))
    m["status"] = Json::string(st_val)
    m["version"] = Json::number(col_int(stmt, 9).to_double())
    m["created_at"] = Json::string(col_str(stmt, 10))
    m["updated_at"] = Json::string(col_str(stmt, 11))
    m["units"] = Json::array(lunits)
    items.push(Json::object(m))
  }
  stmt.finalize() catch { _ => () }
  let out : Map[String, Json] = Map([])
  out["items"] = Json::array(items)
  out["next_cursor"] = Json::string("")
  out["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(out)
}

///|
/// Borrow sample units atomically via `unit_claims` (SA-03, SA-04):
/// Blocks sealed, quarantine, non-available, or already-claimed units with 409 Conflict!
pub fn Store::borrow_sample_units(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_custody_writer(user, "borrow_sample_units")
  let unit_ids = j_str_array(body, "unit_ids")
  let borrower_id = j_int(body, "borrower_id", def=user.userid)
  let borrower_name = j_str(body, "borrower_name", def=user.nickname)
  let due_on = j_str(
    body,
    "due_on",
    def=@plugin_kit.format_date_utc(@plugin_kit.now_sec() + 7L * 86400L),
  )
  let purpose = j_str(body, "purpose")
  let custom_code = j_str(body, "code").to_upper()

  if unit_ids.is_empty() {
    raise @plugin_kit.BadRequest("EMPTY_UNITS", "请选择至少一件待借实物码")
  }
  if purpose == "" {
    raise @plugin_kit.BadRequest("MISSING_PURPOSE", "借样用途不能为空")
  }

  let digest = sha256_str(
    "loan|\{unit_ids.join(",")}| \{borrower_id}|\{borrower_name}|\{due_on}|\{purpose}",
  )
  match self.check_idempotency("borrow_sample_units", idem_key, digest) {
    Some(cached) => return cached
    None => ()
  }

  let loan_id = next_id("loan")
  let loan_code = if custom_code != "" {
    custom_code
  } else {
    "LN-\{@plugin_kit.now_sec() % 100000L}"
  }
  let now = @plugin_kit.now_iso()

  self.with_tx(fn() {
    let unit_meta : Array[(String, String, String, Int32)] = []
    for uid in unit_ids {
      let st = prepare_stmt(
        self.conn,
        "SELECT unit_code, custody_status, sealed, current_holder_name, row_version FROM sample_units WHERE id = ? AND workspace_id = ? AND domain_id = ?",
      )
      bind_str(st, 1, uid)
      bind_str(st, 2, DEFAULT_WORKSPACE_ID)
      bind_str(st, 3, DEFAULT_DOMAIN_ID)
      if !step_row(st) {
        st.finalize() catch { _ => () }
        raise @plugin_kit.NotFound("未找到实物 \{uid}")
      }
      let ucode = col_str(st, 0)
      let cst = col_str(st, 1)
      let sealed = col_bool(st, 2)
      let old_holder = col_str(st, 3)
      let uver = col_int(st, 4)
      st.finalize() catch { _ => () }

      if sealed || cst == "sealed" {
        raise @plugin_kit.Conflict(
          "GOLDEN_SEALED",
          "金样 \{ucode} 已封存，未经独立解封审批严禁借出",
        )
      }
      if cst == "quarantine" {
        raise @plugin_kit.Conflict(
          "UNIT_IN_QUARANTINE",
          "实物 \{ucode} 处于隔离待处置状态，严禁借出",
        )
      }
      if cst != "available" {
        raise @plugin_kit.Conflict(
          "UNIT_NOT_AVAILABLE",
          "实物 \{ucode} 当前状态为 \{cst}，仅在库可用实物可借出",
        )
      }
      unit_meta.push((uid, ucode, old_holder, uver))
    }

    let st_l = prepare_stmt(
      self.conn,
      "INSERT INTO sample_loans (id, workspace_id, domain_id, code, borrower_id, borrower_name, custodian_id, custodian_name, due_on, purpose, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st_l, 1, loan_id)
    bind_str(st_l, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_l, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_l, 4, loan_code)
    bind_int(st_l, 5, borrower_id)
    bind_str(st_l, 6, borrower_name)
    bind_int(st_l, 7, user.userid)
    bind_str(st_l, 8, user.nickname)
    bind_str(st_l, 9, due_on)
    bind_str(st_l, 10, purpose)
    bind_str(st_l, 11, "active")
    bind_str(st_l, 12, now)
    bind_str(st_l, 13, now)
    let _ = st_l.step() catch {
      _ => {
        st_l.finalize() catch { _ => () }
        raise @plugin_kit.Conflict("DUPLICATE_LOAN_CODE", "借样单号已存在")
      }
    }
    st_l.finalize() catch { _ => () }

    for um in unit_meta {
      let (uid, ucode, old_holder, uver) = um
      let st_clm = prepare_stmt(
        self.conn,
        "INSERT INTO unit_claims (unit_id, workspace_id, domain_id, claim_type, claim_id, created_at) VALUES (?,?,?,?,?,?)",
      )
      bind_str(st_clm, 1, uid)
      bind_str(st_clm, 2, DEFAULT_WORKSPACE_ID)
      bind_str(st_clm, 3, DEFAULT_DOMAIN_ID)
      bind_str(st_clm, 4, "loan")
      bind_str(st_clm, 5, loan_id)
      bind_str(st_clm, 6, now)
      let _ = st_clm.step() catch {
        _ => {
          st_clm.finalize() catch { _ => () }
          raise @plugin_kit.Conflict(
            "UNIT_CLAIM_CONFLICT",
            "实物 \{ucode} 已被其他寄样或借样占用，无法重复借出",
          )
        }
      }
      st_clm.finalize() catch { _ => () }

      let st_lu = prepare_stmt(
        self.conn,
        "INSERT INTO loan_units (id, workspace_id, domain_id, loan_id, unit_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?)",
      )
      bind_str(st_lu, 1, next_id("lunit"))
      bind_str(st_lu, 2, DEFAULT_WORKSPACE_ID)
      bind_str(st_lu, 3, DEFAULT_DOMAIN_ID)
      bind_str(st_lu, 4, loan_id)
      bind_str(st_lu, 5, uid)
      bind_str(st_lu, 6, now)
      bind_str(st_lu, 7, now)
      step_and_finalize(st_lu)

      let up_u = prepare_stmt(
        self.conn,
        "UPDATE sample_units SET custody_status = 'on_loan', current_holder_id = ?, current_holder_name = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
      )
      bind_int(up_u, 1, borrower_id)
      bind_str(up_u, 2, borrower_name)
      bind_str(up_u, 3, now)
      bind_str(up_u, 4, uid)
      bind_int(up_u, 5, uver)
      step_and_finalize(up_u)
      if changes_count(self.conn) == 0 {
        raise @plugin_kit.Conflict("VERSION_CONFLICT", "实物 \{ucode} 并发借出冲突")
      }

      self.record_custody_event(
        uid,
        "loan:borrow:\{loan_id}:\{uid}",
        "available",
        "on_loan",
        old_holder,
        borrower_name,
        "借样单 \{loan_code}：\{purpose}",
        user.userid,
        user.nickname,
      )
    }

    self.record_audit(
      user.userid,
      user.nickname,
      "borrow_sample_units",
      "sample_loan",
      loan_id,
      reason=purpose,
      request_id~,
    )
  })

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(loan_id)
  out["code"] = Json::string(loan_code)
  out["borrower_name"] = Json::string(borrower_name)
  out["due_on"] = Json::string(due_on)
  out["status"] = Json::string("active")
  out["version"] = Json::number(1.0)
  let res = Json::object(out)
  self.save_idempotency("borrow_sample_units", idem_key, digest, 201, res)
  res
}

///|
pub fn Store::extend_sample_loan(
  self : Store,
  loan_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_custody_writer(user, "extend_sample_loan")
  let new_due_on = j_str(body, "due_on")
  let reason = j_str(body, "reason", def="保管人批准续借")
  if new_due_on == "" {
    raise @plugin_kit.BadRequest("MISSING_DUE_ON", "请填写新的归还日期")
  }
  let digest = sha256_str("ext|\{loan_id}|\{new_due_on}|\{reason}")
  match self.check_idempotency("extend_sample_loan", idem_key, digest) {
    Some(cached) => return cached
    None => ()
  }
  let st = prepare_stmt(
    self.conn,
    "SELECT status, row_version FROM sample_loans WHERE id = ? AND workspace_id = ? AND domain_id = ?",
  )
  bind_str(st, 1, loan_id)
  bind_str(st, 2, DEFAULT_WORKSPACE_ID)
  bind_str(st, 3, DEFAULT_DOMAIN_ID)
  if !step_row(st) {
    st.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到借样单")
  }
  let status = col_str(st, 0)
  let row_ver = col_int(st, 1)
  st.finalize() catch { _ => () }
  if status == "returned" {
    raise @plugin_kit.Conflict("LOAN_RETURNED", "已归还借样单不可续期")
  }
  let now = @plugin_kit.now_iso()
  let next_st = if status == "overdue" { "active" } else { status }
  self.with_tx(fn() {
    let up = prepare_stmt(
      self.conn,
      "UPDATE sample_loans SET due_on = ?, status = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
    )
    bind_str(up, 1, new_due_on)
    bind_str(up, 2, next_st)
    bind_str(up, 3, now)
    bind_str(up, 4, loan_id)
    bind_int(up, 5, row_ver)
    step_and_finalize(up)
    self.record_audit(
      user.userid,
      user.nickname,
      "extend_sample_loan",
      "sample_loan",
      loan_id,
      before_version=row_ver,
      after_version=row_ver + 1,
      reason="续期至 \{new_due_on}：\{reason}",
      request_id~,
    )
  })
  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(loan_id)
  out["due_on"] = Json::string(new_due_on)
  out["status"] = Json::string(next_st)
  out["version"] = Json::number((row_ver + 1).to_double())
  let res = Json::object(out)
  self.save_idempotency("extend_sample_loan", idem_key, digest, 200, res)
  res
}

///|
/// Return borrowed sample units per physical unit (SA-04):
/// - `condition_after == 'good'` -> unit returns to `available`
/// - `condition_after == 'damaged'` or `'consumed'` or `'lost'` -> unit moves to `quarantine` (cannot be borrowed!)
pub fn Store::return_sample_units(
  self : Store,
  loan_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_custody_writer(user, "return_sample_units")
  let items = j_obj_array(body, "items")
  if items.is_empty() {
    raise @plugin_kit.BadRequest("EMPTY_RETURN_ITEMS", "请指定至少一件归还实物及品相")
  }
  let digest = sha256_str("ret|\{loan_id}|\{Json::object(body).stringify()}")
  match self.check_idempotency("return_sample_units", idem_key, digest) {
    Some(cached) => return cached
    None => ()
  }

  let st = prepare_stmt(
    self.conn,
    "SELECT code, borrower_name, status, row_version FROM sample_loans WHERE id = ? AND workspace_id = ? AND domain_id = ?",
  )
  bind_str(st, 1, loan_id)
  bind_str(st, 2, DEFAULT_WORKSPACE_ID)
  bind_str(st, 3, DEFAULT_DOMAIN_ID)
  if !step_row(st) {
    st.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到借样单")
  }
  let loan_code = col_str(st, 0)
  let borrower_name = col_str(st, 1)
  let _loan_st = col_str(st, 2)
  let row_ver = col_int(st, 3)
  st.finalize() catch { _ => () }

  let now = @plugin_kit.now_iso()
  let mut final_loan_status = "active"
  let returned_summary : Array[Json] = []

  self.with_tx(fn() {
    // Locate quarantine shelf if present
    let q_loc_st = prepare_stmt(
      self.conn,
      "SELECT id FROM sample_locations WHERE zone_type = 'quarantine' LIMIT 1",
    )
    let mut quarantine_loc = ""
    if step_row(q_loc_st) {
      quarantine_loc = col_str(q_loc_st, 0)
    }
    q_loc_st.finalize() catch { _ => () }

    for it in items {
      let uid = j_str(it, "unit_id")
      let cond = j_str(it, "condition_after", def="good")
      let rnote = j_str(it, "notes")
      if uid == "" {
        raise @plugin_kit.BadRequest("MISSING_UNIT_ID", "归还明细缺少 unit_id")
      }
      if cond != "good" && cond != "damaged" && cond != "consumed" && cond != "lost" {
        raise @plugin_kit.BadRequest(
          "INVALID_CONDITION",
          "归还品相仅支持 good / damaged / consumed / lost",
        )
      }

      let lu_chk = prepare_stmt(
        self.conn,
        "SELECT id, returned_at FROM loan_units WHERE loan_id = ? AND unit_id = ?",
      )
      bind_str(lu_chk, 1, loan_id)
      bind_str(lu_chk, 2, uid)
      if !step_row(lu_chk) {
        lu_chk.finalize() catch { _ => () }
        raise @plugin_kit.NotFound("实物 \{uid} 不属于借样单 \{loan_code}")
      }
      let lu_id = col_str(lu_chk, 0)
      let already_ret = col_str(lu_chk, 1)
      lu_chk.finalize() catch { _ => () }
      if already_ret != "" {
        raise @plugin_kit.Conflict("UNIT_ALREADY_RETURNED", "实物 \{uid} 已登记归还")
      }

      let up_lu = prepare_stmt(
        self.conn,
        "UPDATE loan_units SET returned_at = ?, condition_after = ?, return_notes = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?",
      )
      bind_str(up_lu, 1, now)
      bind_str(up_lu, 2, cond)
      bind_str(up_lu, 3, rnote)
      bind_str(up_lu, 4, now)
      bind_str(up_lu, 5, lu_id)
      step_and_finalize(up_lu)

      // Release unit claim
      let del_c = prepare_stmt(
        self.conn,
        "DELETE FROM unit_claims WHERE unit_id = ? AND claim_type = 'loan' AND claim_id = ?",
      )
      bind_str(del_c, 1, uid)
      bind_str(del_c, 2, loan_id)
      step_and_finalize(del_c)

      let next_custody = if cond == "good" { "available" } else { "quarantine" }
      let next_ucond = if cond == "good" { "good" } else { "damaged" }

      if next_custody == "quarantine" && quarantine_loc != "" {
        let up_u = prepare_stmt(
          self.conn,
          "UPDATE sample_units SET custody_status = 'quarantine', condition = ?, location_id = ?, current_holder_id = ?, current_holder_name = ?, notes = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?",
        )
        bind_str(up_u, 1, next_ucond)
        bind_str(up_u, 2, quarantine_loc)
        bind_int(up_u, 3, user.userid)
        bind_str(up_u, 4, user.nickname)
        bind_str(up_u, 5, rnote)
        bind_str(up_u, 6, now)
        bind_str(up_u, 7, uid)
        step_and_finalize(up_u)
      } else {
        let up_u = prepare_stmt(
          self.conn,
          "UPDATE sample_units SET custody_status = ?, condition = ?, current_holder_id = ?, current_holder_name = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?",
        )
        bind_str(up_u, 1, next_custody)
        bind_str(up_u, 2, next_ucond)
        bind_int(up_u, 3, user.userid)
        bind_str(up_u, 4, user.nickname)
        bind_str(up_u, 5, now)
        bind_str(up_u, 6, uid)
        step_and_finalize(up_u)
      }

      self.record_custody_event(
        uid,
        "loan:return:\{loan_id}:\{uid}",
        "on_loan",
        next_custody,
        borrower_name,
        user.nickname,
        "借样单 \{loan_code} 归还验收（品相：\{cond}）\{rnote}",
        user.userid,
        user.nickname,
      )

      let sm : Map[String, Json] = Map([])
      sm["unit_id"] = Json::string(uid)
      sm["condition_after"] = Json::string(cond)
      sm["new_custody_status"] = Json::string(next_custody)
      returned_summary.push(Json::object(sm))
    }

    // Check remaining unreturned units in loan
    let rem_st = prepare_stmt(
      self.conn,
      "SELECT COUNT(1) FROM loan_units WHERE loan_id = ? AND returned_at = ''",
    )
    bind_str(rem_st, 1, loan_id)
    let mut remaining = 0
    if step_row(rem_st) {
      remaining = col_int(rem_st, 0)
    }
    rem_st.finalize() catch { _ => () }

    final_loan_status = if remaining == 0 {
      "returned"
    } else {
      "partially_returned"
    }
    let up_l = prepare_stmt(
      self.conn,
      "UPDATE sample_loans SET status = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?",
    )
    bind_str(up_l, 1, final_loan_status)
    bind_str(up_l, 2, now)
    bind_str(up_l, 3, loan_id)
    step_and_finalize(up_l)

    self.record_audit(
      user.userid,
      user.nickname,
      "return_sample_units",
      "sample_loan",
      loan_id,
      before_version=row_ver,
      after_version=row_ver + 1,
      reason="归还状态：\{final_loan_status}",
      request_id~,
    )
  })

  let out : Map[String, Json] = Map([])
  out["loan_id"] = Json::string(loan_id)
  out["loan_status"] = Json::string(final_loan_status)
  out["returned_units"] = Json::array(returned_summary)
  let res = Json::object(out)
  self.save_idempotency("return_sample_units", idem_key, digest, 200, res)
  res
}

///|
/// Customer return handling: at_customer -> return_in_transit -> available or quarantine
pub fn Store::receive_customer_sample_return(
  self : Store,
  unit_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_custody_writer(user, "receive_customer_sample_return")
  let stage = j_str(body, "stage", def="arrived") // in_transit | arrived
  let condition = j_str(body, "condition", def="good") // good | damaged
  let note = j_str(body, "note", def="客户退样")
  let digest = sha256_str("cret|\{unit_id}|\{stage}|\{condition}|\{note}")
  match self.check_idempotency("receive_customer_sample_return", idem_key, digest) {
    Some(cached) => return cached
    None => ()
  }

  let st = prepare_stmt(
    self.conn,
    "SELECT custody_status, current_holder_name, row_version FROM sample_units WHERE id = ? AND workspace_id = ? AND domain_id = ?",
  )
  bind_str(st, 1, unit_id)
  bind_str(st, 2, DEFAULT_WORKSPACE_ID)
  bind_str(st, 3, DEFAULT_DOMAIN_ID)
  if !step_row(st) {
    st.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到实物")
  }
  let cur_st = col_str(st, 0)
  let old_holder = col_str(st, 1)
  let row_ver = col_int(st, 2)
  st.finalize() catch { _ => () }

  let next_st = if stage == "in_transit" {
    if cur_st != "at_customer" {
      raise @plugin_kit.Conflict("INVALID_STATE", "仅客户处（at_customer）实物可标记退回在途")
    }
    "return_in_transit"
  } else {
    if cur_st != "at_customer" && cur_st != "return_in_transit" {
      raise @plugin_kit.Conflict("INVALID_STATE", "仅客户处或退回在途实物可办理客户退样入库")
    }
    if condition == "good" { "available" } else { "quarantine" }
  }
  let now = @plugin_kit.now_iso()
  self.with_tx(fn() {
    let up = prepare_stmt(
      self.conn,
      "UPDATE sample_units SET custody_status = ?, condition = ?, current_holder_id = ?, current_holder_name = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
    )
    bind_str(up, 1, next_st)
    bind_str(up, 2, if condition == "good" { "good" } else { "damaged" })
    bind_int(up, 3, if next_st == "return_in_transit" { 0 } else { user.userid })
    bind_str(
      up,
      4,
      if next_st == "return_in_transit" { "退回承运人" } else { user.nickname },
    )
    bind_str(up, 5, now)
    bind_str(up, 6, unit_id)
    bind_int(up, 7, row_ver)
    step_and_finalize(up)

    self.record_custody_event(
      unit_id,
      "cust_return:\{unit_id}:\{row_ver}:\{next_st}",
      cur_st,
      next_st,
      old_holder,
      if next_st == "return_in_transit" { "退回承运人" } else { user.nickname },
      note,
      user.userid,
      user.nickname,
    )
    self.record_audit(
      user.userid,
      user.nickname,
      "receive_customer_sample_return",
      "sample_unit",
      unit_id,
      before_version=row_ver,
      after_version=row_ver + 1,
      reason=note,
      request_id~,
    )
  })

  let out : Map[String, Json] = Map([])
  out["unit_id"] = Json::string(unit_id)
  out["custody_status"] = Json::string(next_st)
  out["version"] = Json::number((row_ver + 1).to_double())
  let res = Json::object(out)
  self.save_idempotency("receive_customer_sample_return", idem_key, digest, 200, res)
  res
}

///|
pub fn Store::list_sample_dispositions(
  self : Store,
  status~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT d.id, d.unit_id, d.type, d.reason, d.evidence_ref, d.requested_by, d.requested_by_name,
      #|       d.approver_id, d.approver_name, d.decision, d.decision_note, d.status, d.row_version,
      #|       d.created_at, d.updated_at, u.unit_code, u.custody_status, r.code, r.title, v.rev_label
      #|FROM sample_dispositions d
      #|JOIN sample_units u ON d.unit_id = u.id
      #|JOIN sample_spec_versions v ON u.spec_version_id = v.id
      #|JOIN sample_requests r ON v.request_id = r.id
      #|WHERE d.workspace_id = ? AND d.domain_id = ?
      #|ORDER BY d.updated_at DESC
    ),
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  let items : Array[Json] = []
  while step_row(stmt) {
    let st_val = col_str(stmt, 11)
    if status != "" && status != "all" && st_val != status {
      continue
    }
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(col_str(stmt, 0))
    m["unit_id"] = Json::string(col_str(stmt, 1))
    m["type"] = Json::string(col_str(stmt, 2))
    m["reason"] = Json::string(col_str(stmt, 3))
    m["evidence_ref"] = Json::string(col_str(stmt, 4))
    m["requested_by"] = Json::number(col_int(stmt, 5).to_double())
    m["requested_by_name"] = Json::string(col_str(stmt, 6))
    m["approver_id"] = Json::number(col_int(stmt, 7).to_double())
    m["approver_name"] = Json::string(col_str(stmt, 8))
    m["decision"] = Json::string(col_str(stmt, 9))
    m["decision_note"] = Json::string(col_str(stmt, 10))
    m["status"] = Json::string(st_val)
    m["version"] = Json::number(col_int(stmt, 12).to_double())
    m["created_at"] = Json::string(col_str(stmt, 13))
    m["updated_at"] = Json::string(col_str(stmt, 14))
    m["unit_code"] = Json::string(col_str(stmt, 15))
    m["unit_custody_status"] = Json::string(col_str(stmt, 16))
    m["request_code"] = Json::string(col_str(stmt, 17))
    m["request_title"] = Json::string(col_str(stmt, 18))
    m["rev_label"] = Json::string(col_str(stmt, 19))
    items.push(Json::object(m))
  }
  stmt.finalize() catch { _ => () }
  let out : Map[String, Json] = Map([])
  out["items"] = Json::array(items)
  out["next_cursor"] = Json::string("")
  out["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(out)
}

///|
pub fn Store::request_sample_disposition(
  self : Store,
  unit_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_custody_writer(user, "request_sample_disposition")
  let dtype = j_str(body, "type")
  let reason = j_str(body, "reason")
  let evidence_ref = j_str(body, "evidence_ref")
  if dtype != "scrap" &&
    dtype != "customer_retain" &&
    dtype != "loss" &&
    dtype != "repair_release" &&
    dtype != "loss_recovery" {
    raise @plugin_kit.BadRequest(
      "INVALID_DISPOSITION_TYPE",
      "处置类型仅支持 scrap / customer_retain / loss / repair_release / loss_recovery",
    )
  }
  if reason == "" {
    raise @plugin_kit.BadRequest("MISSING_REASON", "处置申请必须填写事实原因")
  }
  let digest = sha256_str("disp_req|\{unit_id}|\{dtype}|\{reason}|\{evidence_ref}")
  match self.check_idempotency("request_sample_disposition", idem_key, digest) {
    Some(cached) => return cached
    None => ()
  }

  let u_stmt = prepare_stmt(
    self.conn,
    "SELECT custody_status, sealed FROM sample_units WHERE id = ? AND workspace_id = ? AND domain_id = ?",
  )
  bind_str(u_stmt, 1, unit_id)
  bind_str(u_stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(u_stmt, 3, DEFAULT_DOMAIN_ID)
  if !step_row(u_stmt) {
    u_stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到实物")
  }
  let cst = col_str(u_stmt, 0)
  let sealed = col_bool(u_stmt, 1)
  u_stmt.finalize() catch { _ => () }

  if sealed || cst == "sealed" {
    raise @plugin_kit.Conflict(
      "GOLDEN_SEALED",
      "已封金样不可直接发起报废/留客处置，须先完成独立解封审批",
    )
  }
  if dtype == "repair_release" && cst != "quarantine" {
    raise @plugin_kit.Conflict("NOT_IN_QUARANTINE", "仅隔离待处置（quarantine）实物可申请修复转可用")
  }
  if dtype == "loss_recovery" && cst != "lost" {
    raise @plugin_kit.Conflict("NOT_LOST", "仅已确认遗失（lost）实物可发起找回恢复申请")
  }
  if dtype == "customer_retain" && cst != "at_customer" {
    raise @plugin_kit.Conflict("NOT_AT_CUSTOMER", "仅客户处（at_customer）实物可申请客户留样")
  }

  let disp_id = next_id("disp")
  let now = @plugin_kit.now_iso()
  self.with_tx(fn() {
    let st = prepare_stmt(
      self.conn,
      "INSERT INTO sample_dispositions (id, workspace_id, domain_id, unit_id, type, reason, evidence_ref, requested_by, requested_by_name, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st, 1, disp_id)
    bind_str(st, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st, 3, DEFAULT_DOMAIN_ID)
    bind_str(st, 4, unit_id)
    bind_str(st, 5, dtype)
    bind_str(st, 6, reason)
    bind_str(st, 7, evidence_ref)
    bind_int(st, 8, user.userid)
    bind_str(st, 9, user.nickname)
    bind_str(st, 10, "pending")
    bind_str(st, 11, now)
    bind_str(st, 12, now)
    step_and_finalize(st)
    self.record_audit(
      user.userid,
      user.nickname,
      "request_sample_disposition",
      "sample_disposition",
      disp_id,
      reason="\{dtype}: \{reason}",
      request_id~,
    )
  })
  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(disp_id)
  out["unit_id"] = Json::string(unit_id)
  out["type"] = Json::string(dtype)
  out["status"] = Json::string("pending")
  out["version"] = Json::number(1.0)
  let res = Json::object(out)
  self.save_idempotency("request_sample_disposition", idem_key, digest, 201, res)
  res
}

///|
/// Independent disposition approval (SA-04, SA-07):
/// Approver MUST NOT equal requester! Transitions unit atomically and appends custody event (never deletes loss history).
pub fn Store::review_sample_disposition(
  self : Store,
  disp_id : String,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_governance_approver(user, "review_sample_disposition")
  let decision = j_str(body, "decision")
  let note = j_str(body, "note")
  if decision != "approve" && decision != "reject" {
    raise @plugin_kit.BadRequest("INVALID_DECISION", "审批结论仅支持 approve 或 reject")
  }
  let digest = sha256_str("disp_rev|\{disp_id}|\{decision}|\{note}")
  match self.check_idempotency("review_sample_disposition", idem_key, digest) {
    Some(cached) => return cached
    None => ()
  }

  let st = prepare_stmt(
    self.conn,
    "SELECT d.unit_id, d.type, d.reason, d.requested_by, d.status, d.row_version, u.custody_status, u.current_holder_name FROM sample_dispositions d JOIN sample_units u ON d.unit_id = u.id WHERE d.id = ? AND d.workspace_id = ? AND d.domain_id = ?",
  )
  bind_str(st, 1, disp_id)
  bind_str(st, 2, DEFAULT_WORKSPACE_ID)
  bind_str(st, 3, DEFAULT_DOMAIN_ID)
  if !step_row(st) {
    st.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到处置申请")
  }
  let unit_id = col_str(st, 0)
  let dtype = col_str(st, 1)
  let req_reason = col_str(st, 2)
  let req_by = col_int(st, 3)
  let status = col_str(st, 4)
  let row_ver = col_int(st, 5)
  let cur_cst = col_str(st, 6)
  let cur_holder = col_str(st, 7)
  st.finalize() catch { _ => () }

  if status != "pending" {
    raise @plugin_kit.Conflict("ALREADY_REVIEWED", "该处置申请已完成审批")
  }
  if req_by == user.userid {
    raise @plugin_kit.Forbidden("SELF_APPROVAL_FORBIDDEN")
  }

  let now = @plugin_kit.now_iso()
  let next_disp_status = if decision == "approve" { "approved" } else { "rejected" }
  let next_unit_status = if decision == "approve" {
    match dtype {
      "scrap" => "scrapped"
      "customer_retain" => "customer_retained"
      "loss" => "lost"
      "repair_release" => "available"
      "loss_recovery" => "available"
      _ => cur_cst
    }
  } else {
    cur_cst
  }

  self.with_tx(fn() {
    let up = prepare_stmt(
      self.conn,
      "UPDATE sample_dispositions SET status = ?, approver_id = ?, approver_name = ?, decision = ?, decision_note = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
    )
    bind_str(up, 1, next_disp_status)
    bind_int(up, 2, user.userid)
    bind_str(up, 3, user.nickname)
    bind_str(up, 4, decision)
    bind_str(up, 5, note)
    bind_str(up, 6, now)
    bind_str(up, 7, disp_id)
    bind_int(up, 8, row_ver)
    step_and_finalize(up)

    if decision == "approve" {
      // Release any active claim if transitioning to terminal lost/scrapped/customer_retained
      let del_c = prepare_stmt(
        self.conn,
        "DELETE FROM unit_claims WHERE unit_id = ?",
      )
      bind_str(del_c, 1, unit_id)
      step_and_finalize(del_c)

      let next_cond = if next_unit_status == "available" {
        "good"
      } else if next_unit_status == "scrapped" {
        "unusable"
      } else {
        "good"
      }
      let up_u = prepare_stmt(
        self.conn,
        "UPDATE sample_units SET custody_status = ?, condition = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?",
      )
      bind_str(up_u, 1, next_unit_status)
      bind_str(up_u, 2, next_cond)
      bind_str(up_u, 3, now)
      bind_str(up_u, 4, unit_id)
      step_and_finalize(up_u)

      self.record_custody_event(
        unit_id,
        "disp:approve:\{disp_id}",
        cur_cst,
        next_unit_status,
        cur_holder,
        cur_holder,
        "独立审批通过处置（\{dtype}）：\{req_reason} \{note}",
        user.userid,
        user.nickname,
      )
    }

    self.record_audit(
      user.userid,
      user.nickname,
      "review_sample_disposition",
      "sample_disposition",
      disp_id,
      before_version=row_ver,
      after_version=row_ver + 1,
      reason="\{decision}: \{note}",
      request_id~,
    )
  })

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(disp_id)
  out["unit_id"] = Json::string(unit_id)
  out["status"] = Json::string(next_disp_status)
  out["new_custody_status"] = Json::string(next_unit_status)
  out["version"] = Json::number((row_ver + 1).to_double())
  let res = Json::object(out)
  self.save_idempotency("review_sample_disposition", idem_key, digest, 200, res)
  res
}

///|
pub fn Store::list_sample_counts(self : Store) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT c.id, c.code, c.location_id, COALESCE(l.code, 'ALL'), c.cutoff_at, c.expected_units_json, c.counted_units_json, c.missing_units_json, c.surplus_units_json, c.status, c.notes, c.counted_by_name, c.created_at FROM sample_inventory_counts c LEFT JOIN sample_locations l ON c.location_id = l.id WHERE c.workspace_id = ? AND c.domain_id = ? ORDER BY c.created_at DESC",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  let items : Array[Json] = []
  while step_row(stmt) {
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(col_str(stmt, 0))
    m["code"] = Json::string(col_str(stmt, 1))
    m["location_id"] = Json::string(col_str(stmt, 2))
    m["location_code"] = Json::string(col_str(stmt, 3))
    m["cutoff_at"] = Json::string(col_str(stmt, 4))
    m["expected_units"] = parse_json_or_empty_arr(col_str(stmt, 5))
    m["counted_units"] = parse_json_or_empty_arr(col_str(stmt, 6))
    m["missing_units"] = parse_json_or_empty_arr(col_str(stmt, 7))
    m["surplus_units"] = parse_json_or_empty_arr(col_str(stmt, 8))
    m["status"] = Json::string(col_str(stmt, 9))
    m["notes"] = Json::string(col_str(stmt, 10))
    m["counted_by_name"] = Json::string(col_str(stmt, 11))
    m["created_at"] = Json::string(col_str(stmt, 12))
    items.push(Json::object(m))
  }
  stmt.finalize() catch { _ => () }
  let out : Map[String, Json] = Map([])
  out["items"] = Json::array(items)
  out["next_cursor"] = Json::string("")
  out["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(out)
}

///|
/// Sample room inventory count (SA-06):
/// Freezes expected in-room units (`available`, `reserved`, `quarantine`, `sealed`) at cutoff,
/// compares with scanned `counted_unit_codes`, flags missing & surplus for investigation —
/// NEVER auto-deletes missing units or auto-fabricates surplus units!
pub fn Store::count_sample_room(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
  idem_key~ : String = "",
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_custody_writer(user, "count_sample_room")
  let location_id = j_str(body, "location_id")
  let counted_codes = j_str_array(body, "counted_unit_codes")
  let notes = j_str(body, "notes")
  let cutoff_at = j_str(body, "cutoff_at", def=@plugin_kit.now_iso())

  let digest = sha256_str(
    "cnt|\{location_id}|\{cutoff_at}|\{counted_codes.join(",")}",
  )
  match self.check_idempotency("count_sample_room", idem_key, digest) {
    Some(cached) => return cached
    None => ()
  }

  // Expected in-room units (mutually exclusive in-room statuses)
  let expected : Array[String] = []
  let st = if location_id != "" && location_id != "all" {
    let s = prepare_stmt(
      self.conn,
      "SELECT unit_code FROM sample_units WHERE workspace_id = ? AND domain_id = ? AND location_id = ? AND custody_status IN ('available','reserved','quarantine','sealed') ORDER BY unit_code ASC",
    )
    bind_str(s, 1, DEFAULT_WORKSPACE_ID)
    bind_str(s, 2, DEFAULT_DOMAIN_ID)
    bind_str(s, 3, location_id)
    s
  } else {
    let s = prepare_stmt(
      self.conn,
      "SELECT unit_code FROM sample_units WHERE workspace_id = ? AND domain_id = ? AND custody_status IN ('available','reserved','quarantine','sealed') ORDER BY unit_code ASC",
    )
    bind_str(s, 1, DEFAULT_WORKSPACE_ID)
    bind_str(s, 2, DEFAULT_DOMAIN_ID)
    s
  }
  while step_row(st) {
    expected.push(col_str(st, 0))
  }
  st.finalize() catch { _ => () }

  let counted_norm : Array[String] = []
  for c in counted_codes {
    let up = c.to_upper()
    if !counted_norm.contains(up) {
      counted_norm.push(up)
    }
  }

  let missing : Array[String] = []
  for e in expected {
    if !counted_norm.contains(e) {
      missing.push(e)
    }
  }
  let surplus : Array[String] = []
  for c in counted_norm {
    if !expected.contains(c) {
      surplus.push(c)
    }
  }

  let status = if missing.is_empty() && surplus.is_empty() {
    "balanced"
  } else {
    "discrepancy_pending"
  }

  let to_json_arr = fn(arr : Array[String]) -> Json {
    let j : Array[Json] = []
    for s in arr {
      j.push(Json::string(s))
    }
    Json::array(j)
  }

  let cnt_id = next_id("cnt")
  let cnt_code = "CNT-\{@plugin_kit.now_sec() % 100000L}"
  let now = @plugin_kit.now_iso()

  self.with_tx(fn() {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO sample_inventory_counts (id, workspace_id, domain_id, code, location_id, cutoff_at, expected_units_json, counted_units_json, missing_units_json, surplus_units_json, manifest_json, status, notes, counted_by, counted_by_name, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(ins, 1, cnt_id)
    bind_str(ins, 2, DEFAULT_WORKSPACE_ID)
    bind_str(ins, 3, DEFAULT_DOMAIN_ID)
    bind_str(ins, 4, cnt_code)
    bind_str(ins, 5, location_id)
    bind_str(ins, 6, cutoff_at)
    bind_str(ins, 7, to_json_arr(expected).stringify())
    bind_str(ins, 8, to_json_arr(counted_norm).stringify())
    bind_str(ins, 9, to_json_arr(missing).stringify())
    bind_str(ins, 10, to_json_arr(surplus).stringify())
    bind_str(ins, 11, "{}")
    bind_str(ins, 12, status)
    bind_str(ins, 13, notes)
    bind_int(ins, 14, user.userid)
    bind_str(ins, 15, user.nickname)
    bind_str(ins, 16, now)
    bind_str(ins, 17, now)
    step_and_finalize(ins)

    self.record_audit(
      user.userid,
      user.nickname,
      "count_sample_room",
      "sample_inventory_count",
      cnt_id,
      reason="应盘 \{expected.length()}，实盘 \{counted_norm.length()}，缺件 \{missing.length()}，盈余 \{surplus.length()}（不自动删改实物）",
      request_id~,
    )
  })

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(cnt_id)
  out["code"] = Json::string(cnt_code)
  out["location_id"] = Json::string(location_id)
  out["cutoff_at"] = Json::string(cutoff_at)
  out["expected_units"] = to_json_arr(expected)
  out["counted_units"] = to_json_arr(counted_norm)
  out["missing_units"] = to_json_arr(missing)
  out["surplus_units"] = to_json_arr(surplus)
  out["status"] = Json::string(status)
  out["auto_mutated_units"] = Json::boolean(false)
  let res = Json::object(out)
  self.save_idempotency("count_sample_room", idem_key, digest, 201, res)
  res
}

///|
/// Sample Room & Version Confirmation Metrics (separated per PRD §4.④ + conservation invariant verification!)
pub fn Store::get_sample_metrics(
  self : Store,
  spec_version_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  // 1. Mutually exclusive physical custody buckets
  let buckets : Map[String, Int32] = Map([
    ("available", 0),
    ("reserved", 0),
    ("quarantine", 0),
    ("sealed", 0),
    ("on_loan", 0),
    ("in_transit", 0),
    ("return_in_transit", 0),
    ("at_customer", 0),
    ("customer_retained", 0),
    ("scrapped", 0),
    ("lost", 0),
  ])
  let u_stmt = if spec_version_id != "" {
    let s = prepare_stmt(
      self.conn,
      "SELECT custody_status, COUNT(1) FROM sample_units WHERE workspace_id = ? AND domain_id = ? AND spec_version_id = ? GROUP BY custody_status",
    )
    bind_str(s, 1, DEFAULT_WORKSPACE_ID)
    bind_str(s, 2, DEFAULT_DOMAIN_ID)
    bind_str(s, 3, spec_version_id)
    s
  } else {
    let s = prepare_stmt(
      self.conn,
      "SELECT custody_status, COUNT(1) FROM sample_units WHERE workspace_id = ? AND domain_id = ? GROUP BY custody_status",
    )
    bind_str(s, 1, DEFAULT_WORKSPACE_ID)
    bind_str(s, 2, DEFAULT_DOMAIN_ID)
    s
  }
  let mut total_units = 0
  while step_row(u_stmt) {
    let st = col_str(u_stmt, 0)
    let cnt = col_int(u_stmt, 1)
    buckets[st] = cnt
    total_units = total_units + cnt
  }
  u_stmt.finalize() catch { _ => () }

  let accepted_from_receipts = if spec_version_id != "" {
    let s = prepare_stmt(
      self.conn,
      "SELECT COALESCE(SUM(rc.accepted_qty), 0) FROM sample_receipts rc JOIN sample_builds b ON rc.build_id = b.id WHERE b.spec_version_id = ?",
    )
    bind_str(s, 1, spec_version_id)
    let mut v = 0
    if step_row(s) {
      v = col_int(s, 0)
    }
    s.finalize() catch { _ => () }
    v
  } else {
    query_single_int(
      self.conn,
      "SELECT COALESCE(SUM(accepted_qty), 0) FROM sample_receipts",
    )
  }

  let rejected_from_receipts = if spec_version_id != "" {
    let s = prepare_stmt(
      self.conn,
      "SELECT COALESCE(SUM(rc.rejected_qty), 0) FROM sample_receipts rc JOIN sample_builds b ON rc.build_id = b.id WHERE b.spec_version_id = ?",
    )
    bind_str(s, 1, spec_version_id)
    let mut v = 0
    if step_row(s) {
      v = col_int(s, 0)
    }
    s.finalize() catch { _ => () }
    v
  } else {
    query_single_int(
      self.conn,
      "SELECT COALESCE(SUM(rejected_qty), 0) FROM sample_receipts",
    )
  }

  let b_avail = buckets.get("available").unwrap_or(0)
  let b_res = buckets.get("reserved").unwrap_or(0)
  let b_quar = buckets.get("quarantine").unwrap_or(0)
  let b_seal = buckets.get("sealed").unwrap_or(0)
  let b_loan = buckets.get("on_loan").unwrap_or(0)
  let b_trans = buckets.get("in_transit").unwrap_or(0) +
    buckets.get("return_in_transit").unwrap_or(0)
  let b_cust = buckets.get("at_customer").unwrap_or(0)
  let b_ret = buckets.get("customer_retained").unwrap_or(0)
  let b_scrap = buckets.get("scrapped").unwrap_or(0)
  let b_lost = buckets.get("lost").unwrap_or(0)

  let in_room_total = b_avail + b_res + b_quar + b_seal
  let external_active_total = b_loan + b_trans + b_cust
  let terminal_total = b_ret + b_scrap + b_lost
  let bucket_sum = in_room_total + external_active_total + terminal_total

  // 2. Version confirmation & request pipeline metrics (separate from physical custody!)
  let total_requests = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM sample_requests",
  )
  let confirmed_requests = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM sample_requests WHERE status = 'confirmed'",
  )
  let frozen_specs = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM sample_spec_versions WHERE status = 'frozen'",
  )
  let active_shipments = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM sample_shipments WHERE status IN ('reserved','in_transit','delivered')",
  )
  let active_loans = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM sample_loans WHERE status IN ('active','partially_returned','overdue')",
  )
  let overdue_loans = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM sample_loans WHERE status = 'overdue'",
  )
  let pending_dispositions = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM sample_dispositions WHERE status = 'pending'",
  )
  let pending_unseals = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM golden_samples WHERE status = 'unseal_requested'",
  )
  let active_grants = query_single_int(
    self.conn,
    "SELECT COUNT(1) FROM confirmation_grants WHERE revoked_at = '' AND used_at = ''",
  )

  let cust_m : Map[String, Json] = Map([])
  cust_m["accepted_total"] = Json::number(accepted_from_receipts.to_double())
  cust_m["rejected_not_cataloged"] = Json::number(
    rejected_from_receipts.to_double(),
  )
  cust_m["unit_total"] = Json::number(total_units.to_double())
  cust_m["bucket_sum"] = Json::number(bucket_sum.to_double())
  cust_m["conservation_balanced"] = Json::boolean(
    bucket_sum == total_units && total_units == accepted_from_receipts,
  )
  cust_m["in_room_total"] = Json::number(in_room_total.to_double())
  cust_m["external_active_total"] = Json::number(
    external_active_total.to_double(),
  )
  cust_m["terminal_total"] = Json::number(terminal_total.to_double())
  let bobj : Map[String, Json] = Map([])
  bobj["available"] = Json::number(b_avail.to_double())
  bobj["reserved"] = Json::number(b_res.to_double())
  bobj["quarantine"] = Json::number(b_quar.to_double())
  bobj["sealed"] = Json::number(b_seal.to_double())
  bobj["on_loan"] = Json::number(b_loan.to_double())
  bobj["in_transit"] = Json::number(b_trans.to_double())
  bobj["at_customer"] = Json::number(b_cust.to_double())
  bobj["customer_retained"] = Json::number(b_ret.to_double())
  bobj["scrapped"] = Json::number(b_scrap.to_double())
  bobj["lost"] = Json::number(b_lost.to_double())
  cust_m["buckets"] = Json::object(bobj)

  let ver_m : Map[String, Json] = Map([])
  ver_m["total_requests"] = Json::number(total_requests.to_double())
  ver_m["confirmed_requests"] = Json::number(confirmed_requests.to_double())
  ver_m["frozen_specs"] = Json::number(frozen_specs.to_double())
  ver_m["active_shipments"] = Json::number(active_shipments.to_double())
  ver_m["active_loans"] = Json::number(active_loans.to_double())
  ver_m["overdue_loans"] = Json::number(overdue_loans.to_double())
  ver_m["pending_dispositions"] = Json::number(pending_dispositions.to_double())
  ver_m["pending_unseals"] = Json::number(pending_unseals.to_double())
  ver_m["active_public_grants"] = Json::number(active_grants.to_double())

  let out : Map[String, Json] = Map([])
  out["custody_conservation"] = Json::object(cust_m)
  out["version_pipeline"] = Json::object(ver_m)
  out["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(out)
}

///|
/// SA-07: Reconstruct every unit's custody state purely from append-only `custody_events`
/// and verify it matches `sample_units.custody_status` 100%!
pub fn Store::verify_custody_reconstruction(
  self : Store,
) -> (Bool, Int32, Int32) raise @plugin_kit.ApiFail {
  let u_stmt = prepare_stmt(
    self.conn,
    "SELECT id, custody_status FROM sample_units WHERE workspace_id = ? AND domain_id = ?",
  )
  bind_str(u_stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(u_stmt, 2, DEFAULT_DOMAIN_ID)
  let mut checked = 0
  let mut mismatches = 0
  while step_row(u_stmt) {
    let uid = col_str(u_stmt, 0)
    let actual_st = col_str(u_stmt, 1)
    let ev_st = prepare_stmt(
      self.conn,
      "SELECT to_state FROM custody_events WHERE unit_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1",
    )
    bind_str(ev_st, 1, uid)
    let mut reconstructed = ""
    if step_row(ev_st) {
      reconstructed = col_str(ev_st, 0)
    }
    ev_st.finalize() catch { _ => () }
    checked = checked + 1
    if reconstructed != actual_st {
      mismatches = mismatches + 1
    }
  }
  u_stmt.finalize() catch { _ => () }
  (mismatches == 0, checked, mismatches)
}

///|
/// SA-07: Idempotent overdue loan sweep across server restarts.
/// Generates at most ONE `outbox` reminder per (loan_id, due_on) via UNIQUE `dedupe_key`.
pub fn Store::sweep_overdue_loans(
  self : Store,
  today_override~ : String = "",
) -> Int32 raise @plugin_kit.ApiFail {
  let today = if today_override != "" {
    today_override
  } else {
    @plugin_kit.format_date_utc(@plugin_kit.now_sec())
  }
  let st = prepare_stmt(
    self.conn,
    "SELECT id, code, borrower_name, due_on, status FROM sample_loans WHERE workspace_id = ? AND domain_id = ? AND status IN ('active','partially_returned','overdue') AND due_on < ?",
  )
  bind_str(st, 1, DEFAULT_WORKSPACE_ID)
  bind_str(st, 2, DEFAULT_DOMAIN_ID)
  bind_str(st, 3, today)
  let overdue_list : Array[(String, String, String, String, String)] = []
  while step_row(st) {
    overdue_list.push(
      (
        col_str(st, 0),
        col_str(st, 1),
        col_str(st, 2),
        col_str(st, 3),
        col_str(st, 4),
      ),
    )
  }
  st.finalize() catch { _ => () }

  let now = @plugin_kit.now_iso()
  let mut inserted_count = 0
  if overdue_list.is_empty() {
    return 0
  }
  self.with_tx(fn() {
    for item in overdue_list {
      let (lid, lcode, bname, due_on, cur_st) = item
      if cur_st != "overdue" {
        let up = prepare_stmt(
          self.conn,
          "UPDATE sample_loans SET status = 'overdue', updated_at = ?, row_version = row_version + 1 WHERE id = ?",
        )
        bind_str(up, 1, now)
        bind_str(up, 2, lid)
        step_and_finalize(up)
      }
      let dedupe_key = "overdue_loan:\{lid}:\{due_on}"
      let payload : Map[String, Json] = Map([])
      payload["loan_id"] = Json::string(lid)
      payload["loan_code"] = Json::string(lcode)
      payload["borrower_name"] = Json::string(bname)
      payload["due_on"] = Json::string(due_on)
      let ins = prepare_stmt(
        self.conn,
        "INSERT OR IGNORE INTO outbox (id, workspace_id, domain_id, dedupe_key, topic, payload_json, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
      )
      bind_str(ins, 1, next_id("out"))
      bind_str(ins, 2, DEFAULT_WORKSPACE_ID)
      bind_str(ins, 3, DEFAULT_DOMAIN_ID)
      bind_str(ins, 4, dedupe_key)
      bind_str(ins, 5, "sample_loan_overdue_reminder")
      bind_str(ins, 6, Json::object(payload).stringify())
      bind_str(ins, 7, "pending")
      bind_str(ins, 8, now)
      bind_str(ins, 9, now)
      step_and_finalize(ins)
      if changes_count(self.conn) > 0 {
        inserted_count = inserted_count + 1
      }
    }
  })
  inserted_count
}

///|
pub fn Store::count_outbox_by_topic(
  self : Store,
  topic : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let st = prepare_stmt(
    self.conn,
    "SELECT COUNT(1) FROM outbox WHERE workspace_id = ? AND domain_id = ? AND topic = ?",
  )
  bind_str(st, 1, DEFAULT_WORKSPACE_ID)
  bind_str(st, 2, DEFAULT_DOMAIN_ID)
  bind_str(st, 3, topic)
  let mut cnt = 0
  if step_row(st) {
    cnt = col_int(st, 0)
  }
  st.finalize() catch { _ => () }
  cnt
}

///|
/// Common C5 endpoints: Audit Events, Settings, Templates, Imports, Exports, Files, Jobs, Task Links
pub fn Store::list_audit_events(
  self : Store,
  entity_type~ : String = "",
  limit~ : Int32 = 80,
) -> Json raise @plugin_kit.ApiFail {
  let eff = if limit <= 0 || limit > 100 { 80 } else { limit }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, actor_id, actor_name, action, entity_type, entity_id, before_version, after_version, reason, source, request_id, created_at FROM audit_events WHERE workspace_id = ? AND domain_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  bind_int(stmt, 3, eff)
  let items : Array[Json] = []
  while step_row(stmt) {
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
  stmt.finalize() catch { _ => () }
  let out : Map[String, Json] = Map([])
  out["items"] = Json::array(items)
  out["next_cursor"] = Json::string("")
  out["as_of"] = Json::string(@plugin_kit.now_iso())
  Json::object(out)
}

///|
pub fn Store::get_settings(self : Store) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT key, value_json, row_version, updated_at FROM settings WHERE workspace_id = ? AND domain_id = ?",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  let out : Map[String, Json] = Map([])
  while step_row(stmt) {
    out[col_str(stmt, 0)] = parse_json_or_empty_obj(col_str(stmt, 1))
  }
  stmt.finalize() catch { _ => () }
  let used_bytes = query_single_int64(
    self.conn,
    "SELECT COALESCE(SUM(size_bytes), 0) FROM files",
  )
  out["storage_used_bytes"] = Json::number(used_bytes.to_double())
  out["storage_quota_bytes"] = Json::number(
    WORKSPACE_UPLOAD_QUOTA_BYTES.to_double(),
  )
  Json::object(out)
}

///|
pub fn Store::update_settings(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_admin(user, "update_settings")
  let key = j_str(body, "key", def="organization")
  let val = match body.get("value") {
    Some(v) => v.stringify()
    None => Json::object(body).stringify()
  }
  let now = @plugin_kit.now_iso()
  self.with_tx(fn() {
    let st = prepare_stmt(
      self.conn,
      "INSERT INTO settings (id, workspace_id, domain_id, key, value_json, updated_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(workspace_id, domain_id, key) DO UPDATE SET value_json = excluded.value_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at, row_version = row_version + 1",
    )
    bind_str(st, 1, next_id("set"))
    bind_str(st, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st, 3, DEFAULT_DOMAIN_ID)
    bind_str(st, 4, key)
    bind_str(st, 5, val)
    bind_int(st, 6, user.userid)
    bind_str(st, 7, now)
    bind_str(st, 8, now)
    step_and_finalize(st)
    self.record_audit(
      user.userid,
      user.nickname,
      "update_settings",
      "settings",
      key,
      request_id~,
    )
  })
  self.get_settings()
}

///|
pub fn Store::list_templates(self : Store) -> Json raise @plugin_kit.ApiFail {
  let st = prepare_stmt(
    self.conn,
    "SELECT id, code, name, kind, active_version_no, updated_at FROM templates WHERE workspace_id = ? AND domain_id = ? ORDER BY code ASC",
  )
  bind_str(st, 1, DEFAULT_WORKSPACE_ID)
  bind_str(st, 2, DEFAULT_DOMAIN_ID)
  let items : Array[Json] = []
  while step_row(st) {
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(col_str(st, 0))
    m["code"] = Json::string(col_str(st, 1))
    m["name"] = Json::string(col_str(st, 2))
    m["kind"] = Json::string(col_str(st, 3))
    m["active_version_no"] = Json::number(col_int(st, 4).to_double())
    m["updated_at"] = Json::string(col_str(st, 5))
    items.push(Json::object(m))
  }
  st.finalize() catch { _ => () }
  let out : Map[String, Json] = Map([])
  out["items"] = Json::array(items)
  Json::object(out)
}

///|
pub fn Store::create_template(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_admin(user, "create_template")
  let code = j_str(body, "code").to_upper()
  let name = j_str(body, "name")
  let kind = j_str(body, "kind", def="sample_request_csv")
  let schema_json = match body.get("schema") {
    Some(s) => s.stringify()
    None => "{}"
  }
  if code == "" || name == "" {
    raise @plugin_kit.BadRequest("MISSING_FIELDS", "模板编码与名称不能为空")
  }
  let tid = next_id("tpl")
  let now = @plugin_kit.now_iso()
  self.with_tx(fn() {
    let st = prepare_stmt(
      self.conn,
      "INSERT INTO templates (id, workspace_id, domain_id, code, name, kind, active_version_no, created_at, updated_at) VALUES (?,?,?,?,?,?,1,?,?)",
    )
    bind_str(st, 1, tid)
    bind_str(st, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st, 3, DEFAULT_DOMAIN_ID)
    bind_str(st, 4, code)
    bind_str(st, 5, name)
    bind_str(st, 6, kind)
    bind_str(st, 7, now)
    bind_str(st, 8, now)
    step_and_finalize(st)
    let stv = prepare_stmt(
      self.conn,
      "INSERT INTO template_versions (id, workspace_id, domain_id, template_id, version_no, schema_json, created_by, created_at, updated_at) VALUES (?,?,?,?,1,?,?,?,?)",
    )
    bind_str(stv, 1, next_id("tplv"))
    bind_str(stv, 2, DEFAULT_WORKSPACE_ID)
    bind_str(stv, 3, DEFAULT_DOMAIN_ID)
    bind_str(stv, 4, tid)
    bind_str(stv, 5, schema_json)
    bind_int(stv, 6, user.userid)
    bind_str(stv, 7, now)
    bind_str(stv, 8, now)
    step_and_finalize(stv)
    self.record_audit(
      user.userid,
      user.nickname,
      "create_template",
      "template",
      tid,
      request_id~,
    )
  })
  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(tid)
  out["code"] = Json::string(code)
  out["name"] = Json::string(name)
  out["active_version_no"] = Json::number(1.0)
  Json::object(out)
}

///|
pub fn Store::create_template_version(
  self : Store,
  tid : String,
  body : Map[String, Json],
  user : AuthUser,
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_admin(user, "create_template_version")
  let st = prepare_stmt(
    self.conn,
    "SELECT active_version_no FROM templates WHERE id = ?",
  )
  bind_str(st, 1, tid)
  if !step_row(st) {
    st.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到模板")
  }
  let next_v = col_int(st, 0) + 1
  st.finalize() catch { _ => () }
  let schema_json = match body.get("schema") {
    Some(s) => s.stringify()
    None => "{}"
  }
  let now = @plugin_kit.now_iso()
  self.with_tx(fn() {
    let stv = prepare_stmt(
      self.conn,
      "INSERT INTO template_versions (id, workspace_id, domain_id, template_id, version_no, schema_json, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
    )
    bind_str(stv, 1, next_id("tplv"))
    bind_str(stv, 2, DEFAULT_WORKSPACE_ID)
    bind_str(stv, 3, DEFAULT_DOMAIN_ID)
    bind_str(stv, 4, tid)
    bind_int(stv, 5, next_v)
    bind_str(stv, 6, schema_json)
    bind_int(stv, 7, user.userid)
    bind_str(stv, 8, now)
    bind_str(stv, 9, now)
    step_and_finalize(stv)
    let up = prepare_stmt(
      self.conn,
      "UPDATE templates SET active_version_no = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ?",
    )
    bind_int(up, 1, next_v)
    bind_str(up, 2, now)
    bind_str(up, 3, tid)
    step_and_finalize(up)
    self.record_audit(
      user.userid,
      user.nickname,
      "create_template_version",
      "template",
      tid,
      request_id~,
    )
  })
  let out : Map[String, Json] = Map([])
  out["template_id"] = Json::string(tid)
  out["version_no"] = Json::number(next_v.to_double())
  Json::object(out)
}

///|
/// C4/C5 CSV Import Preview & Commit (sample_requests batch import, max 10,000 rows, per-row validation)
pub fn Store::preview_import(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  require_request_writer(user, "preview_import")
  let kind = j_str(body, "kind", def="sample_requests")
  let filename = j_str(body, "filename", def="import.csv")
  let rows = j_obj_array(body, "rows")
  if rows.length() > 10000 {
    raise @plugin_kit.PayloadTooLarge("单次导入超过 10,000 行上限")
  }
  let run_id = next_id("imp")
  let now = @plugin_kit.now_iso()
  let mut valid_cnt = 0
  let mut err_cnt = 0
  let row_out : Array[Json] = []

  self.with_tx(fn() {
    let st_r = prepare_stmt(
      self.conn,
      "INSERT INTO import_runs (id, workspace_id, domain_id, kind, source_filename, status, total_rows, valid_rows, error_rows, created_by, created_at, updated_at) VALUES (?,?,?,?,?,'previewed',?,?,?,?,?,?)",
    )
    bind_str(st_r, 1, run_id)
    bind_str(st_r, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_r, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_r, 4, kind)
    bind_str(st_r, 5, filename)
    bind_int(st_r, 6, rows.length())
    bind_int(st_r, 7, 0)
    bind_int(st_r, 8, 0)
    bind_int(st_r, 9, user.userid)
    bind_str(st_r, 10, now)
    bind_str(st_r, 11, now)
    step_and_finalize(st_r)

    for i = 0; i < rows.length(); i = i + 1 {
      let r = rows[i]
      let code = j_str(r, "code")
      let title = j_str(r, "title")
      let cname = j_str(r, "customer_name")
      let qty = j_int(r, "target_qty", def=1)
      let mut rstat = "valid"
      let mut emsg = ""
      if title == "" || cname == "" {
        rstat = "error"
        emsg = "缺少标题或客户名称"
      } else if qty <= 0 {
        rstat = "error"
        emsg = "目标件数必须为正整数"
      }
      if rstat == "valid" {
        valid_cnt = valid_cnt + 1
      } else {
        err_cnt = err_cnt + 1
      }
      let st_i = prepare_stmt(
        self.conn,
        "INSERT INTO import_rows (id, workspace_id, domain_id, import_run_id, row_no, source_key, raw_json, status, error_msg, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
      )
      bind_str(st_i, 1, next_id("impr"))
      bind_str(st_i, 2, DEFAULT_WORKSPACE_ID)
      bind_str(st_i, 3, DEFAULT_DOMAIN_ID)
      bind_str(st_i, 4, run_id)
      bind_int(st_i, 5, i + 1)
      bind_str(st_i, 6, code)
      bind_str(st_i, 7, Json::object(r).stringify())
      bind_str(st_i, 8, rstat)
      bind_str(st_i, 9, emsg)
      bind_str(st_i, 10, now)
      bind_str(st_i, 11, now)
      step_and_finalize(st_i)

      let rm : Map[String, Json] = Map([])
      rm["row_no"] = Json::number((i + 1).to_double())
      rm["source_key"] = Json::string(code)
      rm["status"] = Json::string(rstat)
      rm["error"] = Json::string(emsg)
      row_out.push(Json::object(rm))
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
  })

  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(run_id)
  out["kind"] = Json::string(kind)
  out["status"] = Json::string("previewed")
  out["total_rows"] = Json::number(rows.length().to_double())
  out["valid_rows"] = Json::number(valid_cnt.to_double())
  out["error_rows"] = Json::number(err_cnt.to_double())
  out["rows"] = Json::array(row_out)
  Json::object(out)
}

///|
pub fn Store::commit_import(
  self : Store,
  run_id : String,
  user : AuthUser,
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_human(user, "commit_import")
  require_request_writer(user, "commit_import")
  let st = prepare_stmt(
    self.conn,
    "SELECT status, error_rows FROM import_runs WHERE id = ? AND workspace_id = ? AND domain_id = ?",
  )
  bind_str(st, 1, run_id)
  bind_str(st, 2, DEFAULT_WORKSPACE_ID)
  bind_str(st, 3, DEFAULT_DOMAIN_ID)
  if !step_row(st) {
    st.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到导入预检批次")
  }
  let status = col_str(st, 0)
  let err_rows = col_int(st, 1)
  st.finalize() catch { _ => () }
  if status == "committed" {
    return self.get_import(run_id)
  }
  if err_rows > 0 {
    raise @plugin_kit.Conflict(
      "IMPORT_HAS_ERRORS",
      "预检批次存在 \{err_rows} 条错误行，修正前拒绝提交（不留下半张正式单）",
    )
  }

  let r_stmt = prepare_stmt(
    self.conn,
    "SELECT id, raw_json FROM import_rows WHERE import_run_id = ? AND status = 'valid' ORDER BY row_no ASC",
  )
  bind_str(r_stmt, 1, run_id)
  let valid_list : Array[(String, String)] = []
  while step_row(r_stmt) {
    valid_list.push((col_str(r_stmt, 0), col_str(r_stmt, 1)))
  }
  r_stmt.finalize() catch { _ => () }

  let mut committed = 0
  let mut skipped = 0
  for pair in valid_list {
    let parsed = parse_json_or_empty_obj(pair.1)
    match parsed {
      Object(m) => {
        let ok = try {
          let _ = self.create_sample_request(m, user, request_id~)
          true
        } catch {
          _ => false
        }
        let up_r = prepare_stmt(
          self.conn,
          "UPDATE import_rows SET status = ? WHERE id = ?",
        )
        bind_str(up_r, 1, if ok { "committed" } else { "skipped" })
        bind_str(up_r, 2, pair.0)
        step_and_finalize(up_r)
        if ok {
          committed = committed + 1
        } else {
          skipped = skipped + 1
        }
      }
      _ => ()
    }
  }
  let up = prepare_stmt(
    self.conn,
    "UPDATE import_runs SET status = 'committed', committed_rows = ?, updated_at = ? WHERE id = ?",
  )
  bind_int(up, 1, committed)
  bind_str(up, 2, @plugin_kit.now_iso())
  bind_str(up, 3, run_id)
  step_and_finalize(up)
  self.record_audit(
    user.userid,
    user.nickname,
    "commit_import",
    "import_run",
    run_id,
    reason="提交 \{committed}，跳过 \{skipped}",
    request_id~,
  )
  self.get_import(run_id)
}

///|
pub fn Store::get_import(
  self : Store,
  run_id : String,
) -> Json raise @plugin_kit.ApiFail {
  let st = prepare_stmt(
    self.conn,
    "SELECT id, kind, source_filename, status, total_rows, valid_rows, error_rows, committed_rows, created_at FROM import_runs WHERE id = ?",
  )
  bind_str(st, 1, run_id)
  if !step_row(st) {
    st.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到导入批次")
  }
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(col_str(st, 0))
  m["kind"] = Json::string(col_str(st, 1))
  m["source_filename"] = Json::string(col_str(st, 2))
  m["status"] = Json::string(col_str(st, 3))
  m["total_rows"] = Json::number(col_int(st, 4).to_double())
  m["valid_rows"] = Json::number(col_int(st, 5).to_double())
  m["error_rows"] = Json::number(col_int(st, 6).to_double())
  m["committed_rows"] = Json::number(col_int(st, 7).to_double())
  m["created_at"] = Json::string(col_str(st, 8))
  st.finalize() catch { _ => () }
  Json::object(m)
}

///|
/// C4/C5 Formula-Safe UTF-8 BOM CSV Export (sample_units / shipments / golden_production_manifest)
pub fn Store::create_export(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_human(user, "create_export")
  let kind = j_str(body, "kind", def="sample_units")
  let sb = StringBuilder::new()
  // UTF-8 BOM for Excel Chinese safety (C4)
  sb.write_char('\u{FEFF}')
  let mut row_count = 0

  if kind == "golden_manifest" {
    sb.write_string("封样编号,需求编号,产品名称,技术版次,实物码,客户名称,保管人,保留至,状态\r\n")
    let st = prepare_stmt(
      self.conn,
      "SELECT g.seal_no, r.code, r.product_name, v.rev_label, u.unit_code, r.customer_name, g.custodian_name, g.retain_until, g.status FROM golden_samples g JOIN sample_units u ON g.unit_id = u.id JOIN sample_spec_versions v ON g.spec_version_id = v.id JOIN sample_requests r ON v.request_id = r.id WHERE g.workspace_id = ? AND g.domain_id = ? ORDER BY g.seal_no ASC",
    )
    bind_str(st, 1, DEFAULT_WORKSPACE_ID)
    bind_str(st, 2, DEFAULT_DOMAIN_ID)
    while step_row(st) {
      sb.write_string(csv_formula_safe(col_str(st, 0)))
      sb.write_char(',')
      sb.write_string(csv_formula_safe(col_str(st, 1)))
      sb.write_char(',')
      sb.write_string(csv_formula_safe(col_str(st, 2)))
      sb.write_char(',')
      sb.write_string(csv_formula_safe(col_str(st, 3)))
      sb.write_char(',')
      sb.write_string(csv_formula_safe(col_str(st, 4)))
      sb.write_char(',')
      sb.write_string(csv_formula_safe(col_str(st, 5)))
      sb.write_char(',')
      sb.write_string(csv_formula_safe(col_str(st, 6)))
      sb.write_char(',')
      sb.write_string(csv_formula_safe(col_str(st, 7)))
      sb.write_char(',')
      sb.write_string(csv_formula_safe(col_str(st, 8)))
      sb.write_string("\r\n")
      row_count = row_count + 1
    }
    st.finalize() catch { _ => () }
  } else {
    sb.write_string("实物码,需求编号,标题,客户,技术版次,保管状态,柜位,当前持有人,品相,是否金样\r\n")
    let st = prepare_stmt(
      self.conn,
      "SELECT u.unit_code, r.code, r.title, r.customer_name, v.rev_label, u.custody_status, COALESCE(l.code,''), u.current_holder_name, u.condition, u.sealed FROM sample_units u JOIN sample_spec_versions v ON u.spec_version_id = v.id JOIN sample_requests r ON v.request_id = r.id LEFT JOIN sample_locations l ON u.location_id = l.id WHERE u.workspace_id = ? AND u.domain_id = ? ORDER BY u.unit_code ASC",
    )
    bind_str(st, 1, DEFAULT_WORKSPACE_ID)
    bind_str(st, 2, DEFAULT_DOMAIN_ID)
    while step_row(st) {
      sb.write_string(csv_formula_safe(col_str(st, 0)))
      sb.write_char(',')
      sb.write_string(csv_formula_safe(col_str(st, 1)))
      sb.write_char(',')
      sb.write_string(csv_formula_safe(col_str(st, 2)))
      sb.write_char(',')
      sb.write_string(csv_formula_safe(col_str(st, 3)))
      sb.write_char(',')
      sb.write_string(csv_formula_safe(col_str(st, 4)))
      sb.write_char(',')
      sb.write_string(csv_formula_safe(col_str(st, 5)))
      sb.write_char(',')
      sb.write_string(csv_formula_safe(col_str(st, 6)))
      sb.write_char(',')
      sb.write_string(csv_formula_safe(col_str(st, 7)))
      sb.write_char(',')
      sb.write_string(csv_formula_safe(col_str(st, 8)))
      sb.write_char(',')
      sb.write_string(if col_bool(st, 9) { "是" } else { "否" })
      sb.write_string("\r\n")
      row_count = row_count + 1
    }
    st.finalize() catch { _ => () }
  }

  let exp_id = next_id("exp")
  let csv_content = sb.to_string()
  let now = @plugin_kit.now_iso()
  let expires_at = @plugin_kit.format_iso_sec(@plugin_kit.now_sec() + 86400L)
  self.with_tx(fn() {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO export_runs (id, workspace_id, domain_id, kind, filter_json, status, content_text, row_count, created_by, expires_at, created_at, updated_at) VALUES (?,?,?,?,?,'ready',?,?,?,?,?,?)",
    )
    bind_str(ins, 1, exp_id)
    bind_str(ins, 2, DEFAULT_WORKSPACE_ID)
    bind_str(ins, 3, DEFAULT_DOMAIN_ID)
    bind_str(ins, 4, kind)
    bind_str(ins, 5, Json::object(body).stringify())
    bind_str(ins, 6, csv_content)
    bind_int(ins, 7, row_count)
    bind_int(ins, 8, user.userid)
    bind_str(ins, 9, expires_at)
    bind_str(ins, 10, now)
    bind_str(ins, 11, now)
    step_and_finalize(ins)
    self.record_audit(
      user.userid,
      user.nickname,
      "create_export",
      "export_run",
      exp_id,
      reason="导出 \{kind} 共 \{row_count} 行",
      request_id~,
    )
  })
  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(exp_id)
  out["kind"] = Json::string(kind)
  out["row_count"] = Json::number(row_count.to_double())
  out["expires_at"] = Json::string(expires_at)
  out["csv_content"] = Json::string(csv_content)
  Json::object(out)
}

///|
pub fn Store::get_job(
  self : Store,
  job_id : String,
) -> Json raise @plugin_kit.ApiFail {
  let st = prepare_stmt(
    self.conn,
    "SELECT id, kind, status, attempts, result_json, error_message, created_at, updated_at FROM jobs WHERE id = ? AND workspace_id = ? AND domain_id = ?",
  )
  bind_str(st, 1, job_id)
  bind_str(st, 2, DEFAULT_WORKSPACE_ID)
  bind_str(st, 3, DEFAULT_DOMAIN_ID)
  if !step_row(st) {
    st.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到后台任务")
  }
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(col_str(st, 0))
  m["kind"] = Json::string(col_str(st, 1))
  m["status"] = Json::string(col_str(st, 2))
  m["attempts"] = Json::number(col_int(st, 3).to_double())
  m["result"] = parse_json_or_empty_obj(col_str(st, 4))
  m["error_message"] = Json::string(col_str(st, 5))
  m["created_at"] = Json::string(col_str(st, 6))
  m["updated_at"] = Json::string(col_str(st, 7))
  st.finalize() catch { _ => () }
  Json::object(m)
}

///|
pub fn Store::create_task_link(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  require_human(user, "create_task_link")
  let entity_type = j_str(body, "entity_type")
  let entity_id = j_str(body, "entity_id")
  let host_task_id = j_int(body, "host_task_id", def=0)
  let task_title = j_str(body, "task_title")
  if entity_type == "" || entity_id == "" || host_task_id <= 0 {
    raise @plugin_kit.BadRequest(
      "INVALID_TASK_LINK",
      "必须提供有效对象引用和真实宿主任务 ID（禁止无任务 ID 伪关联）",
    )
  }
  let tid = next_id("tlk")
  let now = @plugin_kit.now_iso()
  self.with_tx(fn() {
    let st = prepare_stmt(
      self.conn,
      "INSERT INTO task_links (id, workspace_id, domain_id, entity_type, entity_id, host_task_id, task_title, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st, 1, tid)
    bind_str(st, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st, 3, DEFAULT_DOMAIN_ID)
    bind_str(st, 4, entity_type)
    bind_str(st, 5, entity_id)
    bind_int(st, 6, host_task_id)
    bind_str(st, 7, task_title)
    bind_int(st, 8, user.userid)
    bind_str(st, 9, now)
    bind_str(st, 10, now)
    step_and_finalize(st)
    self.record_audit(
      user.userid,
      user.nickname,
      "create_task_link",
      entity_type,
      entity_id,
      reason="关联任务 #\{host_task_id}",
      request_id~,
    )
  })
  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(tid)
  out["host_task_id"] = Json::number(host_task_id.to_double())
  Json::object(out)
}

///|
pub fn Store::save_file_record(
  self : Store,
  storage_key : String,
  original_name : String,
  mime_type : String,
  size_bytes : Int32,
  sha256_hex : String,
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let used = query_single_int64(
    self.conn,
    "SELECT COALESCE(SUM(size_bytes), 0) FROM files",
  )
  if used + size_bytes.to_int64() > WORKSPACE_UPLOAD_QUOTA_BYTES {
    raise @plugin_kit.PayloadTooLarge("工作区附件存储已达 2 GB 配额上限，已拒绝新附件上传")
  }
  let fid = next_id("fil")
  let now = @plugin_kit.now_iso()
  self.with_tx(fn() {
    let st = prepare_stmt(
      self.conn,
      "INSERT INTO files (id, workspace_id, domain_id, storage_key, original_name, mime_type, size_bytes, sha256_hex, uploaded_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st, 1, fid)
    bind_str(st, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st, 3, DEFAULT_DOMAIN_ID)
    bind_str(st, 4, storage_key)
    bind_str(st, 5, original_name)
    bind_str(st, 6, mime_type)
    bind_int(st, 7, size_bytes)
    bind_str(st, 8, sha256_hex)
    bind_int(st, 9, user.userid)
    bind_str(st, 10, now)
    bind_str(st, 11, now)
    step_and_finalize(st)
    self.record_audit(
      user.userid,
      user.nickname,
      "upload_file",
      "file",
      fid,
      reason=original_name,
    )
  })
  let out : Map[String, Json] = Map([])
  out["id"] = Json::string(fid)
  out["original_name"] = Json::string(original_name)
  out["mime_type"] = Json::string(mime_type)
  out["size_bytes"] = Json::number(size_bytes.to_double())
  out["sha256_hex"] = Json::string(sha256_hex)
  Json::object(out)
}

///|
pub fn Store::get_file_record(
  self : Store,
  file_id : String,
) -> (String, String, String) raise @plugin_kit.ApiFail {
  let st = prepare_stmt(
    self.conn,
    "SELECT storage_key, original_name, mime_type FROM files WHERE id = ? AND workspace_id = ? AND domain_id = ?",
  )
  bind_str(st, 1, file_id)
  bind_str(st, 2, DEFAULT_WORKSPACE_ID)
  bind_str(st, 3, DEFAULT_DOMAIN_ID)
  if !step_row(st) {
    st.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到附件")
  }
  let res = (col_str(st, 0), col_str(st, 1), col_str(st, 2))
  st.finalize() catch { _ => () }
  res
}
