///|
/// Policy terms, coverages, endorsements, incidents, multi-policy coverage preview,
/// and claim creation/inspection operations with strict privacy scoping.

///|
pub fn Store::get_coverage_used_minor(
  self : Store,
  coverage_id : String,
) -> Int64 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(SUM(delta_minor), 0) FROM limit_ledger WHERE workspace_id = ?1 AND domain_id = ?2 AND coverage_id = ?3",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE)
  bind_str(stmt, 2, DEFAULT_DOMAIN)
  bind_str(stmt, 3, coverage_id)
  let mut used = 0L
  if step_row(stmt) {
    used = col_int64(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  used
}

///|
pub fn Store::get_incident_coverage_used_minor(
  self : Store,
  coverage_id : String,
  incident_id : String,
) -> Int64 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(SUM(delta_minor), 0) FROM limit_ledger WHERE workspace_id = ?1 AND domain_id = ?2 AND coverage_id = ?3 AND incident_id = ?4",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE)
  bind_str(stmt, 2, DEFAULT_DOMAIN)
  bind_str(stmt, 3, coverage_id)
  bind_str(stmt, 4, incident_id)
  let mut used = 0L
  if step_row(stmt) {
    used = col_int64(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  used
}

///|
pub fn Store::get_sublimit_used_minor(
  self : Store,
  coverage_id : String,
  sublimit_category : String,
) -> Int64 raise @plugin_kit.ApiFail {
  if sublimit_category == "" {
    return 0L
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(SUM(delta_minor), 0) FROM limit_ledger WHERE workspace_id = ?1 AND domain_id = ?2 AND coverage_id = ?3 AND sublimit_category = ?4",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE)
  bind_str(stmt, 2, DEFAULT_DOMAIN)
  bind_str(stmt, 3, coverage_id)
  bind_str(stmt, 4, sublimit_category)
  let mut used = 0L
  if step_row(stmt) {
    used = col_int64(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  used
}

///|
pub(all) struct ClaimFinancials {
  confirmed_settlement_minor : Int64
  confirmed_fee_minor : Int64
  verified_payout_net_minor : Int64
  verified_fee_net_minor : Int64
  waiver_minor : Int64
  receivable_minor : Int64
  unallocated_excess_minor : Int64
  has_open_dispute : Bool
  has_retention_hold : Bool
  has_pending_limit_exception : Bool
  has_pending_allocation_exception : Bool
}

///|
pub fn ClaimFinancials::to_json(self : ClaimFinancials) -> Json {
  let m : Map[String, Json] = Map([])
  m["confirmed_settlement_minor"] = Json::number(
    self.confirmed_settlement_minor.to_double(),
  )
  m["confirmed_settlement_display"] = Json::string(
    format_minor(self.confirmed_settlement_minor),
  )
  m["confirmed_fee_minor"] = Json::number(self.confirmed_fee_minor.to_double())
  m["verified_payout_net_minor"] = Json::number(
    self.verified_payout_net_minor.to_double(),
  )
  m["verified_payout_net_display"] = Json::string(
    format_minor(self.verified_payout_net_minor),
  )
  m["verified_fee_net_minor"] = Json::number(
    self.verified_fee_net_minor.to_double(),
  )
  m["waiver_minor"] = Json::number(self.waiver_minor.to_double())
  m["receivable_minor"] = Json::number(self.receivable_minor.to_double())
  m["receivable_display"] = Json::string(format_minor(self.receivable_minor))
  m["unallocated_excess_minor"] = Json::number(
    self.unallocated_excess_minor.to_double(),
  )
  m["has_open_dispute"] = Json::boolean(self.has_open_dispute)
  m["has_retention_hold"] = Json::boolean(self.has_retention_hold)
  m["has_pending_limit_exception"] = Json::boolean(
    self.has_pending_limit_exception,
  )
  m["has_pending_allocation_exception"] = Json::boolean(
    self.has_pending_allocation_exception,
  )
  Json::object(m)
}

///|
/// Compute conserved settlement receivable & flags for a claim.
/// Fees and payouts are tracked separately and never offset each other.
/// Over-receipts go to unallocated_excess_minor, NEVER negative receivable.
pub fn Store::get_claim_financials(
  self : Store,
  claim_id : String,
) -> ClaimFinancials raise @plugin_kit.ApiFail {
  // Confirmed settlements net (latest confirmed + adjustments tracked in limit_ledger or confirmed settlements sum)
  let s_stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(SUM(approved_minor), 0), COALESCE(SUM(fee_minor), 0) FROM settlements WHERE workspace_id = ?1 AND domain_id = ?2 AND claim_id = ?3 AND status IN ('confirmed','adjusted')",
  )
  bind_str(s_stmt, 1, DEFAULT_WORKSPACE)
  bind_str(s_stmt, 2, DEFAULT_DOMAIN)
  bind_str(s_stmt, 3, claim_id)
  let mut confirmed_stl = 0L
  let mut confirmed_fee = 0L
  if step_row(s_stmt) {
    confirmed_stl = col_int64(s_stmt, 0)
    confirmed_fee = col_int64(s_stmt, 1)
  }
  s_stmt.finalize() catch { _ => () }

  // Pending limit exception settlements
  let le_stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(1) FROM settlements WHERE workspace_id = ?1 AND domain_id = ?2 AND claim_id = ?3 AND status = 'pending_limit_exception'",
  )
  bind_str(le_stmt, 1, DEFAULT_WORKSPACE)
  bind_str(le_stmt, 2, DEFAULT_DOMAIN)
  bind_str(le_stmt, 3, claim_id)
  let mut has_pending_le = false
  if step_row(le_stmt) {
    has_pending_le = col_int(le_stmt, 0) > 0
  }
  le_stmt.finalize() catch { _ => () }

  // Verified payout receipts net (payout + reversal, strictly excluding fees!)
  let r_stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(SUM(CASE WHEN kind IN ('payout','reversal') AND status IN ('verified','pending_allocation_exception') THEN amount_minor ELSE 0 END), 0), COALESCE(SUM(CASE WHEN kind = 'fee' AND status = 'verified' THEN amount_minor ELSE 0 END), 0), COALESCE(SUM(CASE WHEN status = 'pending_allocation_exception' THEN 1 ELSE 0 END), 0) FROM receipts WHERE workspace_id = ?1 AND domain_id = ?2 AND claim_id = ?3",
  )
  bind_str(r_stmt, 1, DEFAULT_WORKSPACE)
  bind_str(r_stmt, 2, DEFAULT_DOMAIN)
  bind_str(r_stmt, 3, claim_id)
  let mut verified_payout_net = 0L
  let mut verified_fee_net = 0L
  let mut has_alloc_exc = false
  if step_row(r_stmt) {
    verified_payout_net = col_int64(r_stmt, 0)
    verified_fee_net = col_int64(r_stmt, 1)
    has_alloc_exc = col_int(r_stmt, 2) > 0
  }
  r_stmt.finalize() catch { _ => () }

  // Waiver
  let w_stmt = prepare_stmt(
    self.conn,
    "SELECT waiver_minor FROM claims WHERE workspace_id = ?1 AND domain_id = ?2 AND id = ?3",
  )
  bind_str(w_stmt, 1, DEFAULT_WORKSPACE)
  bind_str(w_stmt, 2, DEFAULT_DOMAIN)
  bind_str(w_stmt, 3, claim_id)
  let mut waiver = 0L
  if step_row(w_stmt) {
    waiver = col_int64(w_stmt, 0)
  }
  w_stmt.finalize() catch { _ => () }

  // Open disputes
  let d_stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(1) FROM claim_disputes WHERE workspace_id = ?1 AND domain_id = ?2 AND claim_id = ?3 AND status IN ('open','in_review','escalated')",
  )
  bind_str(d_stmt, 1, DEFAULT_WORKSPACE)
  bind_str(d_stmt, 2, DEFAULT_DOMAIN)
  bind_str(d_stmt, 3, claim_id)
  let mut has_dispute = false
  if step_row(d_stmt) {
    has_dispute = col_int(d_stmt, 0) > 0
  }
  d_stmt.finalize() catch { _ => () }

  // Active retention holds
  let h_stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(1) FROM retention_holds WHERE workspace_id = ?1 AND domain_id = ?2 AND entity_type = 'claim' AND entity_id = ?3 AND active = 1",
  )
  bind_str(h_stmt, 1, DEFAULT_WORKSPACE)
  bind_str(h_stmt, 2, DEFAULT_DOMAIN)
  bind_str(h_stmt, 3, claim_id)
  let mut has_hold = false
  if step_row(h_stmt) {
    has_hold = col_int(h_stmt, 0) > 0
  }
  h_stmt.finalize() catch { _ => () }

  let raw_diff = confirmed_stl - verified_payout_net - waiver
  let receivable = if raw_diff > 0L { raw_diff } else { 0L }
  let excess = if raw_diff < 0L { -raw_diff } else { 0L }

  {
    confirmed_settlement_minor: confirmed_stl,
    confirmed_fee_minor: confirmed_fee,
    verified_payout_net_minor: verified_payout_net,
    verified_fee_net_minor: verified_fee_net,
    waiver_minor: waiver,
    receivable_minor: receivable,
    unallocated_excess_minor: excess,
    has_open_dispute: has_dispute,
    has_retention_hold: has_hold,
    has_pending_limit_exception: has_pending_le,
    has_pending_allocation_exception: has_alloc_exc || excess > 0L,
  }
}

///|
fn Store::list_coverages_for_policy(
  self : Store,
  policy_term_id : String,
) -> Array[Json] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, coverage_type, coverage_name, per_event_limit_minor, aggregate_limit_minor, sublimit_json, deductible_json, payout_ratio_scaled, wording_ref, row_version FROM coverages WHERE workspace_id = ?1 AND domain_id = ?2 AND policy_term_id = ?3 ORDER BY created_at ASC",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE)
  bind_str(stmt, 2, DEFAULT_DOMAIN)
  bind_str(stmt, 3, policy_term_id)
  let items : Array[Json] = []
  while step_row(stmt) {
    let cid = col_str(stmt, 0)
    let per_ev = col_int64(stmt, 3)
    let agg = col_int64(stmt, 4)
    let used = self.get_coverage_used_minor(cid)
    let rem = if agg > used { agg - used } else { 0L }
    let sub_str = col_str(stmt, 5)
    let ded_str = col_str(stmt, 6)
    let (ded_mode, fixed_ded, ded_ratio, _) = parse_deductible_config(ded_str)
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(cid)
    m["policy_term_id"] = Json::string(policy_term_id)
    m["coverage_type"] = Json::string(col_str(stmt, 1))
    m["coverage_name"] = Json::string(col_str(stmt, 2))
    m["per_event_limit_minor"] = Json::number(per_ev.to_double())
    m["aggregate_limit_minor"] = Json::number(agg.to_double())
    m["aggregate_used_minor"] = Json::number(used.to_double())
    m["aggregate_remaining_minor"] = Json::number(rem.to_double())
    m["sublimit_json"] = @json.parse(sub_str) catch { _ => Json::object(Map([])) }
    m["deductible_json"] = @json.parse(ded_str) catch { _ => Json::object(Map([])) }
    m["deductible_mode"] = Json::string(ded_mode)
    m["fixed_deductible_minor"] = Json::number(fixed_ded.to_double())
    m["deductible_ratio_scaled"] = Json::number(ded_ratio.to_double())
    m["payout_ratio_scaled"] = Json::number(col_int64(stmt, 7).to_double())
    m["wording_ref"] = Json::string(col_str(stmt, 8))
    m["version"] = Json::number(col_int(stmt, 9).to_double())
    items.push(Json::object(m))
  }
  stmt.finalize() catch { _ => () }
  items
}

///|
fn Store::list_endorsements_for_policy(
  self : Store,
  policy_term_id : String,
) -> Array[Json] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, coverage_id, version_no, endorsement_no, effective_at, delta_json, reason, evidence_file_id, approved_by, approved_by_name, created_at FROM endorsements WHERE workspace_id = ?1 AND domain_id = ?2 AND policy_term_id = ?3 ORDER BY version_no DESC",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE)
  bind_str(stmt, 2, DEFAULT_DOMAIN)
  bind_str(stmt, 3, policy_term_id)
  let out : Array[Json] = []
  while step_row(stmt) {
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(col_str(stmt, 0))
    m["coverage_id"] = Json::string(col_str(stmt, 1))
    m["version_no"] = Json::number(col_int(stmt, 2).to_double())
    m["endorsement_no"] = Json::string(col_str(stmt, 3))
    m["effective_at"] = Json::string(col_str(stmt, 4))
    m["delta_json"] = @json.parse(col_str(stmt, 5)) catch { _ => Json::object(Map([])) }
    m["reason"] = Json::string(col_str(stmt, 6))
    m["evidence_file_id"] = Json::string(col_str(stmt, 7))
    m["approved_by"] = Json::number(col_int(stmt, 8).to_double())
    m["approved_by_name"] = Json::string(col_str(stmt, 9))
    m["created_at"] = Json::string(col_str(stmt, 10))
    out.push(Json::object(m))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// GET /api/policies (listInsurancePolicies)
pub fn Store::list_policies(
  self : Store,
  user : AuthUser,
  status~ : String = "",
  keyword~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, policy_code, term_no, policy_name, insurer, broker, insured_ref, subject_summary, beneficiary_sensitive, start_at, end_at, timezone, currency, report_window_hours, report_channel_notes, status, created_by, created_by_name, verified_by, verified_by_name, verified_at, created_at, updated_at, row_version FROM policy_terms WHERE workspace_id = ?1 AND domain_id = ?2 ORDER BY start_at DESC, policy_code ASC, term_no DESC",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE)
  bind_str(stmt, 2, DEFAULT_DOMAIN)
  let kw = keyword.trim().to_owned().to_lower()
  let st_filter = status.trim().to_owned().to_lower()
  let items : Array[Json] = []
  while step_row(stmt) {
    let pid = col_str(stmt, 0)
    let pcode = col_str(stmt, 1)
    let pname = col_str(stmt, 3)
    let insurer = col_str(stmt, 4)
    let insured = col_str(stmt, 6)
    let pstatus = col_str(stmt, 15)
    if st_filter != "" && st_filter != "all" && pstatus != st_filter {
      continue
    }
    if kw != "" {
      let hay = (pcode + " " + pname + " " + insurer + " " + insured).to_lower()
      if !hay.contains(kw) {
        continue
      }
    }
    let covs = self.list_coverages_for_policy(pid)
    let ends = self.list_endorsements_for_policy(pid)
    let allowed : Array[Json] = []
    if pstatus == "draft" && user.is_reviewer && !user.is_ai && col_int(stmt, 16) != user.userid {
      allowed.push(Json::string("verify"))
    }
    if (pstatus == "active" || pstatus == "verified") && user.is_reviewer && !user.is_ai {
      allowed.push(Json::string("endorsement"))
    }
    if !user.is_ai && user.is_handler {
      allowed.push(Json::string("renew"))
    }
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(pid)
    m["policy_code"] = Json::string(pcode)
    m["term_no"] = Json::number(col_int(stmt, 2).to_double())
    m["policy_name"] = Json::string(pname)
    m["insurer"] = Json::string(insurer)
    m["broker"] = Json::string(col_str(stmt, 5))
    m["insured_ref"] = Json::string(insured)
    m["subject_summary"] = Json::string(col_str(stmt, 7))
    // Privacy gate (C2/C7): beneficiary info strictly hidden unless explicit privacy access
    if user.has_privacy_access && !user.is_ai {
      m["beneficiary_info"] = Json::string(col_str(stmt, 8))
      m["beneficiary_redacted"] = Json::boolean(false)
    } else {
      m["beneficiary_info"] = Json::string("受隐私权限保护（须独立受益信息授权）")
      m["beneficiary_redacted"] = Json::boolean(true)
    }
    m["start_at"] = Json::string(col_str(stmt, 9))
    m["end_at"] = Json::string(col_str(stmt, 10))
    m["timezone"] = Json::string(col_str(stmt, 11))
    m["currency"] = Json::string(col_str(stmt, 12))
    m["report_window_hours"] = Json::number(col_int(stmt, 13).to_double())
    m["report_channel_notes"] = Json::string(col_str(stmt, 14))
    m["status"] = Json::string(pstatus)
    m["created_by"] = Json::number(col_int(stmt, 16).to_double())
    m["created_by_name"] = Json::string(col_str(stmt, 17))
    m["verified_by"] = Json::number(col_int(stmt, 18).to_double())
    m["verified_by_name"] = Json::string(col_str(stmt, 19))
    m["verified_at"] = Json::string(col_str(stmt, 20))
    m["created_at"] = Json::string(col_str(stmt, 21))
    m["updated_at"] = Json::string(col_str(stmt, 22))
    m["version"] = Json::number(col_int(stmt, 23).to_double())
    m["coverages"] = Json::array(covs)
    m["endorsements"] = Json::array(ends)
    m["allowed_actions"] = Json::array(allowed)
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
/// GET /api/policies/{id} (getInsurancePolicy)
pub fn Store::get_policy(
  self : Store,
  user : AuthUser,
  policy_id : String,
) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, policy_code, term_no, policy_name, insurer, broker, insured_ref, subject_summary, beneficiary_sensitive, start_at, end_at, timezone, currency, report_window_hours, report_channel_notes, status, created_by, created_by_name, verified_by, verified_by_name, verified_at, created_at, updated_at, row_version FROM policy_terms WHERE workspace_id = ?1 AND domain_id = ?2 AND id = ?3",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE)
  bind_str(stmt, 2, DEFAULT_DOMAIN)
  bind_str(stmt, 3, policy_id)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定保单期间")
  }
  let pstatus = col_str(stmt, 15)
  let created_by = col_int(stmt, 16)
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(col_str(stmt, 0))
  m["policy_code"] = Json::string(col_str(stmt, 1))
  m["term_no"] = Json::number(col_int(stmt, 2).to_double())
  m["policy_name"] = Json::string(col_str(stmt, 3))
  m["insurer"] = Json::string(col_str(stmt, 4))
  m["broker"] = Json::string(col_str(stmt, 5))
  m["insured_ref"] = Json::string(col_str(stmt, 6))
  m["subject_summary"] = Json::string(col_str(stmt, 7))
  if user.has_privacy_access && !user.is_ai {
    m["beneficiary_info"] = Json::string(col_str(stmt, 8))
    m["beneficiary_redacted"] = Json::boolean(false)
  } else {
    m["beneficiary_info"] = Json::string("受隐私权限保护（须独立受益信息授权）")
    m["beneficiary_redacted"] = Json::boolean(true)
  }
  m["start_at"] = Json::string(col_str(stmt, 9))
  m["end_at"] = Json::string(col_str(stmt, 10))
  m["timezone"] = Json::string(col_str(stmt, 11))
  m["currency"] = Json::string(col_str(stmt, 12))
  m["report_window_hours"] = Json::number(col_int(stmt, 13).to_double())
  m["report_channel_notes"] = Json::string(col_str(stmt, 14))
  m["status"] = Json::string(pstatus)
  m["created_by"] = Json::number(created_by.to_double())
  m["created_by_name"] = Json::string(col_str(stmt, 17))
  m["verified_by"] = Json::number(col_int(stmt, 18).to_double())
  m["verified_by_name"] = Json::string(col_str(stmt, 19))
  m["verified_at"] = Json::string(col_str(stmt, 20))
  m["created_at"] = Json::string(col_str(stmt, 21))
  m["updated_at"] = Json::string(col_str(stmt, 22))
  m["version"] = Json::number(col_int(stmt, 23).to_double())
  stmt.finalize() catch { _ => () }

  m["coverages"] = Json::array(self.list_coverages_for_policy(policy_id))
  m["endorsements"] = Json::array(self.list_endorsements_for_policy(policy_id))
  let allowed : Array[Json] = []
  if pstatus == "draft" && user.is_reviewer && !user.is_ai && created_by != user.userid {
    allowed.push(Json::string("verify"))
  }
  if (pstatus == "active" || pstatus == "verified") && user.is_reviewer && !user.is_ai {
    allowed.push(Json::string("endorsement"))
  }
  m["allowed_actions"] = Json::array(allowed)
  Json::object(m)
}

///|
/// POST /api/policies (createInsurancePolicyDraft)
/// Supports creating a new policy or renewing an existing policy_code as a new term_no
/// without ever mutating the historical term!
pub fn Store::create_policy_draft(
  self : Store,
  user : AuthUser,
  body : Map[String, Json],
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let policy_code = j_str(body, "policy_code")
  let policy_name = j_str(body, "policy_name")
  let insurer = j_str(body, "insurer")
  let broker = j_str(body, "broker")
  let insured_ref = j_str(body, "insured_ref")
  let subject_summary = j_str(body, "subject_summary")
  let beneficiary_sensitive = j_str(body, "beneficiary_info")
  let start_at = j_str(body, "start_at")
  let end_at = j_str(body, "end_at")
  let timezone = {
    let tz = j_str(body, "timezone")
    if tz == "" { "Asia/Shanghai" } else { tz }
  }
  let currency = {
    let c = j_str(body, "currency")
    if c == "" { "CNY" } else { c.to_upper() }
  }
  let report_window_hours = j_int(body, "report_window_hours", default_val=48)
  let report_channel_notes = j_str(body, "report_channel_notes")
  let is_renewal = j_bool(body, "renew")

  if policy_code == "" || insurer == "" || insured_ref == "" || start_at == "" || end_at == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_REQUIRED_FIELDS",
      "保单号、保险人、被保险主体与保障起止时间均为必填项",
    )
  }
  if end_at <= start_at {
    raise @plugin_kit.BadRequest(
      "INVALID_POLICY_TERM",
      "保障结束时间必须晚于保障开始时间",
    )
  }

  // Determine next term_no (renewals always create a fresh term_no, never overwrite old terms!)
  let max_stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(term_no), 0) FROM policy_terms WHERE workspace_id = ?1 AND domain_id = ?2 AND policy_code = ?3",
  )
  bind_str(max_stmt, 1, DEFAULT_WORKSPACE)
  bind_str(max_stmt, 2, DEFAULT_DOMAIN)
  bind_str(max_stmt, 3, policy_code)
  let mut existing_max = 0
  if step_row(max_stmt) {
    existing_max = col_int(max_stmt, 0)
  }
  max_stmt.finalize() catch { _ => () }

  let explicit_term = j_int(body, "term_no")
  let term_no = if explicit_term > 0 {
    explicit_term
  } else if is_renewal || existing_max > 0 {
    existing_max + 1
  } else {
    1
  }

  let now = @plugin_kit.now_iso()
  let pid = next_id("pol")
  let covs_arr = j_arr(body, "coverages")

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let stmt = prepare_stmt(
      self.conn,
      "INSERT INTO policy_terms(id, workspace_id, domain_id, policy_code, term_no, policy_name, insurer, broker, insured_ref, subject_summary, beneficiary_sensitive, start_at, end_at, timezone, currency, report_window_hours, report_channel_notes, status, created_by, created_by_name, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, 'draft', ?18, ?19, ?20, ?20, 1)",
    )
    bind_str(stmt, 1, pid)
    bind_str(stmt, 2, DEFAULT_WORKSPACE)
    bind_str(stmt, 3, DEFAULT_DOMAIN)
    bind_str(stmt, 4, policy_code)
    bind_int(stmt, 5, term_no)
    bind_str(stmt, 6, if policy_name == "" { policy_code } else { policy_name })
    bind_str(stmt, 7, insurer)
    bind_str(stmt, 8, broker)
    bind_str(stmt, 9, insured_ref)
    bind_str(stmt, 10, subject_summary)
    bind_str(stmt, 11, beneficiary_sensitive)
    bind_str(stmt, 12, start_at)
    bind_str(stmt, 13, end_at)
    bind_str(stmt, 14, timezone)
    bind_str(stmt, 15, currency)
    bind_int(stmt, 16, report_window_hours)
    bind_str(stmt, 17, report_channel_notes)
    bind_int(stmt, 18, user.userid)
    bind_str(stmt, 19, user.nickname)
    bind_str(stmt, 20, now)
    let _ = stmt.step() catch {
      e => {
        stmt.finalize() catch { _ => () }
        raise @plugin_kit.Conflict(
          "POLICY_TERM_CONFLICT",
          "保单号 \{policy_code} 第 \{term_no} 期已存在: \{@debug.to_string(e)}",
        )
      }
    }
    stmt.finalize() catch { _ => () }

    if covs_arr.is_empty() {
      // Create default primary coverage from top-level fields if provided
      let per_ev = j_int64(body, "per_event_limit_minor", default_val=5000000L)
      let agg = j_int64(body, "aggregate_limit_minor", default_val=per_ev)
      let fixed_ded = j_int64(body, "fixed_deductible_minor", default_val=0L)
      let ded_mode = {
        let dm = j_str(body, "deductible_mode")
        if dm == "" { "fixed_before_ratio" } else { dm }
      }
      let ratio = j_int64(body, "payout_ratio_scaled", default_val=10000L)
      let cov_type = {
        let ct = j_str(body, "coverage_type")
        if ct == "" { "property" } else { ct }
      }
      let ded_obj : Map[String, Json] = Map([])
      ded_obj["mode"] = Json::string(ded_mode)
      ded_obj["fixed_minor"] = Json::number(fixed_ded.to_double())
      let c_stmt = prepare_stmt(
        self.conn,
        "INSERT INTO coverages(id, workspace_id, domain_id, policy_term_id, coverage_type, coverage_name, per_event_limit_minor, aggregate_limit_minor, sublimit_json, deductible_json, payout_ratio_scaled, wording_ref, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?13, 1)",
      )
      bind_str(c_stmt, 1, next_id("cov"))
      bind_str(c_stmt, 2, DEFAULT_WORKSPACE)
      bind_str(c_stmt, 3, DEFAULT_DOMAIN)
      bind_str(c_stmt, 4, pid)
      bind_str(c_stmt, 5, cov_type)
      bind_str(c_stmt, 6, j_str(body, "coverage_name"))
      bind_int64(c_stmt, 7, per_ev)
      bind_int64(c_stmt, 8, agg)
      bind_str(c_stmt, 9, j_json_str(body, "sublimit_json", "{}"))
      bind_str(c_stmt, 10, Json::object(ded_obj).stringify())
      bind_int64(c_stmt, 11, ratio)
      bind_str(c_stmt, 12, j_str(body, "wording_ref"))
      bind_str(c_stmt, 13, now)
      step_and_finalize(c_stmt)
    } else {
      for item in covs_arr {
        match item {
          Object(cm) => {
            let ct = {
              let v = j_str(cm, "coverage_type")
              if v == "" { "property" } else { v }
            }
            let per_ev = j_int64(cm, "per_event_limit_minor", default_val=0L)
            let agg = j_int64(cm, "aggregate_limit_minor", default_val=per_ev)
            let ratio = j_int64(cm, "payout_ratio_scaled", default_val=10000L)
            let ded_str = match cm.get("deductible_json") {
              Some(Object(_)) => j_json_str(cm, "deductible_json", "{}")
              Some(String(s)) if s.trim().to_owned() != "" => s.trim().to_owned()
              _ => {
                let d : Map[String, Json] = Map([])
                let dm = j_str(cm, "deductible_mode")
                d["mode"] = Json::string(if dm == "" { "fixed_before_ratio" } else { dm })
                d["fixed_minor"] = Json::number(j_int64(cm, "fixed_deductible_minor").to_double())
                d["ratio_scaled"] = Json::number(j_int64(cm, "deductible_ratio_scaled").to_double())
                d["min_minor"] = Json::number(j_int64(cm, "min_deductible_minor").to_double())
                Json::object(d).stringify()
              }
            }
            let c_stmt = prepare_stmt(
              self.conn,
              "INSERT INTO coverages(id, workspace_id, domain_id, policy_term_id, coverage_type, coverage_name, per_event_limit_minor, aggregate_limit_minor, sublimit_json, deductible_json, payout_ratio_scaled, wording_ref, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?13, 1)",
            )
            bind_str(c_stmt, 1, next_id("cov"))
            bind_str(c_stmt, 2, DEFAULT_WORKSPACE)
            bind_str(c_stmt, 3, DEFAULT_DOMAIN)
            bind_str(c_stmt, 4, pid)
            bind_str(c_stmt, 5, ct)
            bind_str(c_stmt, 6, j_str(cm, "coverage_name"))
            bind_int64(c_stmt, 7, per_ev)
            bind_int64(c_stmt, 8, agg)
            bind_str(c_stmt, 9, j_json_str(cm, "sublimit_json", "{}"))
            bind_str(c_stmt, 10, ded_str)
            bind_int64(c_stmt, 11, ratio)
            bind_str(c_stmt, 12, j_str(cm, "wording_ref"))
            bind_str(c_stmt, 13, now)
            step_and_finalize(c_stmt)
          }
          _ => ()
        }
      }
    }

    self.write_audit(
      user,
      if term_no > 1 { "renew_policy_draft" } else { "create_policy_draft" },
      "policy_term",
      pid,
      before_version=0,
      after_version=1,
      reason="创建保单期间 \{policy_code} 第 \{term_no} 期草稿",
      request_id=request_id,
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.get_policy(user, pid)
}

///|
/// POST /api/policies/{id}/verify (verifyInsurancePolicy)
/// Enforces dual-review (creator != verifier) and transitions draft -> active (or expired if end_at passed).
pub fn Store::verify_policy(
  self : Store,
  user : AuthUser,
  policy_id : String,
  body : Map[String, Json],
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.is_reviewer && !user.is_admin {
    raise @plugin_kit.Forbidden("仅独立复核人可核对保单原单与条款")
  }
  let expected_ver = j_int(body, "expected_version")
  let target_status = {
    let ts = j_str(body, "target_status")
    if ts == "verified" || ts == "active" || ts == "expired" {
      ts
    } else {
      "active"
    }
  }
  let reason = j_str(body, "reason")

  let stmt = prepare_stmt(
    self.conn,
    "SELECT status, created_by, row_version FROM policy_terms WHERE workspace_id = ?1 AND domain_id = ?2 AND id = ?3",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE)
  bind_str(stmt, 2, DEFAULT_DOMAIN)
  bind_str(stmt, 3, policy_id)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定保单期间")
  }
  let cur_status = col_str(stmt, 0)
  let created_by = col_int(stmt, 1)
  let cur_ver = col_int(stmt, 2)
  stmt.finalize() catch { _ => () }

  if expected_ver > 0 && expected_ver != cur_ver {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "保单版本已变更，请刷新后重试")
  }
  if cur_status != "draft" && cur_status != "verified" {
    raise @plugin_kit.Conflict(
      "INVALID_STATE_TRANSITION",
      "当前保单状态（\{cur_status}）不支持重复核对激活",
    )
  }
  if created_by == user.userid {
    raise @plugin_kit.Forbidden("独立核对要求核对人与保单建档人不同，禁止自建自核")
  }

  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let u_stmt = prepare_stmt(
      self.conn,
      "UPDATE policy_terms SET status = ?1, verified_by = ?2, verified_by_name = ?3, verified_at = ?4, updated_at = ?4, row_version = row_version + 1 WHERE id = ?5 AND row_version = ?6",
    )
    bind_str(u_stmt, 1, target_status)
    bind_int(u_stmt, 2, user.userid)
    bind_str(u_stmt, 3, user.nickname)
    bind_str(u_stmt, 4, now)
    bind_str(u_stmt, 5, policy_id)
    bind_int(u_stmt, 6, cur_ver)
    step_and_finalize(u_stmt)
    if changes_count(self.conn) == 0 {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "并发修改冲突，请重试")
    }
    self.write_audit(
      user,
      "verify_policy",
      "policy_term",
      policy_id,
      before_version=cur_ver,
      after_version=cur_ver + 1,
      reason=if reason == "" { "独立核对原单条款并生效" } else { reason },
      request_id=request_id,
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.get_policy(user, policy_id)
}

///|
/// POST /api/policies/{id}/endorsements (recordInsuranceEndorsement)
/// Appends an immutable endorsement version and applies explicit coverage limit deltas atomically.
pub fn Store::record_endorsement(
  self : Store,
  user : AuthUser,
  policy_id : String,
  body : Map[String, Json],
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.is_reviewer && !user.is_admin {
    raise @plugin_kit.Forbidden("仅独立复核人或管理员可登记正式批单")
  }
  let coverage_id = j_str(body, "coverage_id")
  let endorsement_no = j_str(body, "endorsement_no")
  let effective_at = {
    let ea = j_str(body, "effective_at")
    if ea == "" { @plugin_kit.now_iso() } else { ea }
  }
  let reason = j_str(body, "reason")
  let evidence_file_id = j_str(body, "evidence_file_id")
  let agg_delta = j_int64(body, "aggregate_limit_delta_minor", default_val=0L)
  let per_ev_delta = j_int64(body, "per_event_limit_delta_minor", default_val=0L)
  if reason == "" {
    raise @plugin_kit.BadRequest("MISSING_REASON", "批单登记必须填写批单依据说明")
  }

  // Ensure policy exists
  let p_stmt = prepare_stmt(
    self.conn,
    "SELECT row_version FROM policy_terms WHERE workspace_id = ?1 AND domain_id = ?2 AND id = ?3",
  )
  bind_str(p_stmt, 1, DEFAULT_WORKSPACE)
  bind_str(p_stmt, 2, DEFAULT_DOMAIN)
  bind_str(p_stmt, 3, policy_id)
  if !step_row(p_stmt) {
    p_stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定保单期间")
  }
  let p_ver = col_int(p_stmt, 0)
  p_stmt.finalize() catch { _ => () }

  let v_stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(version_no), 0) FROM endorsements WHERE workspace_id = ?1 AND domain_id = ?2 AND policy_term_id = ?3",
  )
  bind_str(v_stmt, 1, DEFAULT_WORKSPACE)
  bind_str(v_stmt, 2, DEFAULT_DOMAIN)
  bind_str(v_stmt, 3, policy_id)
  let mut next_ver = 1
  if step_row(v_stmt) {
    next_ver = col_int(v_stmt, 0) + 1
  }
  v_stmt.finalize() catch { _ => () }

  let delta_obj : Map[String, Json] = Map([])
  delta_obj["aggregate_limit_delta_minor"] = Json::number(agg_delta.to_double())
  delta_obj["per_event_limit_delta_minor"] = Json::number(
    per_ev_delta.to_double(),
  )
  delta_obj["note"] = Json::string(reason)
  let delta_json = Json::object(delta_obj).stringify()
  let eid = next_id("end")
  let now = @plugin_kit.now_iso()

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    if coverage_id != "" && (agg_delta != 0L || per_ev_delta != 0L) {
      let c_check = prepare_stmt(
        self.conn,
        "SELECT aggregate_limit_minor, per_event_limit_minor FROM coverages WHERE id = ?1 AND policy_term_id = ?2",
      )
      bind_str(c_check, 1, coverage_id)
      bind_str(c_check, 2, policy_id)
      if !step_row(c_check) {
        c_check.finalize() catch { _ => () }
        raise @plugin_kit.NotFound("未找到该保单下的指定险别")
      }
      let cur_agg = col_int64(c_check, 0)
      let cur_per = col_int64(c_check, 1)
      c_check.finalize() catch { _ => () }
      let new_agg = cur_agg + agg_delta
      let new_per = cur_per + per_ev_delta
      let used = self.get_coverage_used_minor(coverage_id)
      if new_agg < used || new_per < 0L {
        raise @plugin_kit.Conflict(
          "INVALID_ENDORSEMENT_LIMIT",
          "批单变更后累计限额（\{format_minor(new_agg)}）不可低于已确认核赔占用额（\{format_minor(used)}）",
        )
      }
      let u_cov = prepare_stmt(
        self.conn,
        "UPDATE coverages SET aggregate_limit_minor = ?1, per_event_limit_minor = ?2, updated_at = ?3, row_version = row_version + 1 WHERE id = ?4",
      )
      bind_int64(u_cov, 1, new_agg)
      bind_int64(u_cov, 2, new_per)
      bind_str(u_cov, 3, now)
      bind_str(u_cov, 4, coverage_id)
      step_and_finalize(u_cov)
    }

    let i_stmt = prepare_stmt(
      self.conn,
      "INSERT INTO endorsements(id, workspace_id, domain_id, policy_term_id, coverage_id, version_no, endorsement_no, effective_at, delta_json, reason, evidence_file_id, approved_by, approved_by_name, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?14, 1)",
    )
    bind_str(i_stmt, 1, eid)
    bind_str(i_stmt, 2, DEFAULT_WORKSPACE)
    bind_str(i_stmt, 3, DEFAULT_DOMAIN)
    bind_str(i_stmt, 4, policy_id)
    bind_str(i_stmt, 5, coverage_id)
    bind_int(i_stmt, 6, next_ver)
    bind_str(i_stmt, 7, endorsement_no)
    bind_str(i_stmt, 8, effective_at)
    bind_str(i_stmt, 9, delta_json)
    bind_str(i_stmt, 10, reason)
    bind_str(i_stmt, 11, evidence_file_id)
    bind_int(i_stmt, 12, user.userid)
    bind_str(i_stmt, 13, user.nickname)
    bind_str(i_stmt, 14, now)
    step_and_finalize(i_stmt)

    self.write_audit(
      user,
      "record_endorsement",
      "policy_term",
      policy_id,
      before_version=p_ver,
      after_version=p_ver,
      reason=reason,
      request_id=request_id,
      detail=Json::object(delta_obj),
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.get_policy(user, policy_id)
}

///|
/// List incidents (with strict privacy filtering on injury summary).
pub fn Store::list_incidents(
  self : Store,
  user : AuthUser,
  keyword~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, title, occurred_at, reported_at, timezone, location_redacted, subject_ref, cause_summary, initial_loss_minor, currency, has_injury, injury_summary_sensitive, status, created_by, created_by_name, created_at, updated_at, row_version FROM incidents WHERE workspace_id = ?1 AND domain_id = ?2 ORDER BY occurred_at DESC",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE)
  bind_str(stmt, 2, DEFAULT_DOMAIN)
  let kw = keyword.trim().to_owned().to_lower()
  let items : Array[Json] = []
  while step_row(stmt) {
    let code = col_str(stmt, 1)
    let title = col_str(stmt, 2)
    let loc = col_str(stmt, 6)
    let subj = col_str(stmt, 7)
    if kw != "" {
      let hay = (code + " " + title + " " + loc + " " + subj).to_lower()
      if !hay.contains(kw) {
        continue
      }
    }
    let has_inj = col_bool(stmt, 11)
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(col_str(stmt, 0))
    m["code"] = Json::string(code)
    m["title"] = Json::string(title)
    m["occurred_at"] = Json::string(col_str(stmt, 3))
    m["reported_at"] = Json::string(col_str(stmt, 4))
    m["timezone"] = Json::string(col_str(stmt, 5))
    m["location_redacted"] = Json::string(loc)
    m["subject_ref"] = Json::string(subj)
    m["cause_summary"] = Json::string(col_str(stmt, 8))
    m["initial_loss_minor"] = Json::number(col_int64(stmt, 9).to_double())
    m["currency"] = Json::string(col_str(stmt, 10))
    // IN-07: Do NOT expose injury details or leak injury status/count to unauthorized users or AI!
    if user.has_privacy_access && !user.is_ai {
      m["has_injury"] = Json::boolean(has_inj)
      m["injury_summary"] = Json::string(col_str(stmt, 12))
      m["injury_redacted"] = Json::boolean(false)
    } else {
      m["injury_redacted"] = Json::boolean(true)
    }
    m["status"] = Json::string(col_str(stmt, 13))
    m["created_by"] = Json::number(col_int(stmt, 14).to_double())
    m["created_by_name"] = Json::string(col_str(stmt, 15))
    m["created_at"] = Json::string(col_str(stmt, 16))
    m["updated_at"] = Json::string(col_str(stmt, 17))
    m["version"] = Json::number(col_int(stmt, 18).to_double())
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
/// POST /api/incidents (createInsuranceIncidentDraft)
pub fn Store::create_incident_draft(
  self : Store,
  user : AuthUser,
  body : Map[String, Json],
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let code = {
    let c = j_str(body, "code")
    if c == "" { "SG-" + (@plugin_kit.now_ms() % 1000000L).to_string() } else { c }
  }
  let title = j_str(body, "title")
  let occurred_at = j_str(body, "occurred_at")
  let reported_at = {
    let r = j_str(body, "reported_at")
    if r == "" { @plugin_kit.now_iso() } else { r }
  }
  let timezone = {
    let tz = j_str(body, "timezone")
    if tz == "" { "Asia/Shanghai" } else { tz }
  }
  let location_redacted = j_str(body, "location_redacted")
  let subject_ref = j_str(body, "subject_ref")
  let cause_summary = j_str(body, "cause_summary")
  let initial_loss_minor = j_int64(body, "initial_loss_minor", default_val=0L)
  let currency = {
    let cur = j_str(body, "currency")
    if cur == "" { "CNY" } else { cur.to_upper() }
  }
  let has_injury = j_bool(body, "has_injury")
  let injury_summary = j_str(body, "injury_summary")

  if title == "" || occurred_at == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_REQUIRED_FIELDS",
      "事故标题与事发时间为必填项",
    )
  }
  if has_injury && !user.has_privacy_access && injury_summary != "" {
    // Allow recording minimal fact, or require privacy access for medical summary
    if user.is_ai {
      raise @plugin_kit.Forbidden("AI 助手不可写入伤情敏感摘要")
    }
  }

  let iid = next_id("inc")
  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let stmt = prepare_stmt(
      self.conn,
      "INSERT INTO incidents(id, workspace_id, domain_id, code, title, occurred_at, reported_at, timezone, location_redacted, subject_ref, cause_summary, initial_loss_minor, currency, has_injury, injury_summary_sensitive, status, created_by, created_by_name, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, 'open', ?16, ?17, ?18, ?18, 1)",
    )
    bind_str(stmt, 1, iid)
    bind_str(stmt, 2, DEFAULT_WORKSPACE)
    bind_str(stmt, 3, DEFAULT_DOMAIN)
    bind_str(stmt, 4, code)
    bind_str(stmt, 5, title)
    bind_str(stmt, 6, occurred_at)
    bind_str(stmt, 7, reported_at)
    bind_str(stmt, 8, timezone)
    bind_str(stmt, 9, location_redacted)
    bind_str(stmt, 10, subject_ref)
    bind_str(stmt, 11, cause_summary)
    bind_int64(stmt, 12, initial_loss_minor)
    bind_str(stmt, 13, currency)
    bind_bool(stmt, 14, has_injury)
    bind_str(stmt, 15, injury_summary)
    bind_int(stmt, 16, user.userid)
    bind_str(stmt, 17, user.nickname)
    bind_str(stmt, 18, now)
    let _ = stmt.step() catch {
      e => {
        stmt.finalize() catch { _ => () }
        raise @plugin_kit.Conflict(
          "INCIDENT_CODE_EXISTS",
          "事故编号 \{code} 已存在: \{@debug.to_string(e)}",
        )
      }
    }
    stmt.finalize() catch { _ => () }

    self.write_audit(
      user,
      "create_incident",
      "incident",
      iid,
      before_version=0,
      after_version=1,
      reason="登记事故 \{code}（\{title}）",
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
  m["id"] = Json::string(iid)
  m["code"] = Json::string(code)
  m["title"] = Json::string(title)
  m["occurred_at"] = Json::string(occurred_at)
  m["reported_at"] = Json::string(reported_at)
  m["timezone"] = Json::string(timezone)
  m["location_redacted"] = Json::string(location_redacted)
  m["subject_ref"] = Json::string(subject_ref)
  m["cause_summary"] = Json::string(cause_summary)
  m["initial_loss_minor"] = Json::number(initial_loss_minor.to_double())
  m["currency"] = Json::string(currency)
  m["status"] = Json::string("open")
  m["version"] = Json::number(1.0)
  Json::object(m)
}

///|
/// POST /api/incidents/{id}/coverage-preview (previewIncidentCoverage)
/// Evaluates all policy terms & coverages against incident occurred_at:
/// - Expired policy terms STILL match incidents that occurred inside [start_at, end_at] (IN-05)!
/// - Incidents outside [start_at, end_at] are flagged as "outside_coverage_manual_review" (NEVER auto-denied!).
pub fn Store::preview_incident_coverage(
  self : Store,
  _user : AuthUser,
  incident_id : String,
) -> Json raise @plugin_kit.ApiFail {
  let i_stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, title, occurred_at, reported_at, currency FROM incidents WHERE workspace_id = ?1 AND domain_id = ?2 AND id = ?3",
  )
  bind_str(i_stmt, 1, DEFAULT_WORKSPACE)
  bind_str(i_stmt, 2, DEFAULT_DOMAIN)
  bind_str(i_stmt, 3, incident_id)
  if !step_row(i_stmt) {
    i_stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定事故记录")
  }
  let inc_code = col_str(i_stmt, 1)
  let inc_title = col_str(i_stmt, 2)
  let occurred_at = col_str(i_stmt, 3)
  let reported_at = col_str(i_stmt, 4)
  let inc_currency = col_str(i_stmt, 5)
  i_stmt.finalize() catch { _ => () }

  let p_stmt = prepare_stmt(
    self.conn,
    "SELECT p.id, p.policy_code, p.term_no, p.policy_name, p.insurer, p.start_at, p.end_at, p.currency, p.report_window_hours, p.status, c.id, c.coverage_type, c.coverage_name, c.per_event_limit_minor, c.aggregate_limit_minor, c.deductible_json, c.payout_ratio_scaled FROM policy_terms p JOIN coverages c ON c.policy_term_id = p.id WHERE p.workspace_id = ?1 AND p.domain_id = ?2 ORDER BY p.start_at DESC",
  )
  bind_str(p_stmt, 1, DEFAULT_WORKSPACE)
  bind_str(p_stmt, 2, DEFAULT_DOMAIN)
  let candidates : Array[Json] = []
  let mut in_window_count = 0
  while step_row(p_stmt) {
    let start_at = col_str(p_stmt, 5)
    let end_at = col_str(p_stmt, 6)
    let p_status = col_str(p_stmt, 9)
    let rep_win = col_int(p_stmt, 8)
    let cov_id = col_str(p_stmt, 10)
    let agg_limit = col_int64(p_stmt, 14)
    let used = self.get_coverage_used_minor(cov_id)
    let rem = if agg_limit > used { agg_limit - used } else { 0L }
    let (in_window, match_status, warnings) = evaluate_coverage_window(
      occurred_at,
      reported_at,
      start_at,
      end_at,
      p_status,
      rep_win,
    )
    if in_window {
      in_window_count = in_window_count + 1
    }
    let warn_json : Array[Json] = warnings.map(fn(w) { Json::string(w) })
    let m : Map[String, Json] = Map([])
    m["policy_term_id"] = Json::string(col_str(p_stmt, 0))
    m["policy_code"] = Json::string(col_str(p_stmt, 1))
    m["term_no"] = Json::number(col_int(p_stmt, 2).to_double())
    m["policy_name"] = Json::string(col_str(p_stmt, 3))
    m["insurer"] = Json::string(col_str(p_stmt, 4))
    m["policy_status"] = Json::string(p_status)
    m["start_at"] = Json::string(start_at)
    m["end_at"] = Json::string(end_at)
    m["currency"] = Json::string(col_str(p_stmt, 7))
    m["coverage_id"] = Json::string(cov_id)
    m["coverage_type"] = Json::string(col_str(p_stmt, 11))
    m["coverage_name"] = Json::string(col_str(p_stmt, 12))
    m["per_event_limit_minor"] = Json::number(col_int64(p_stmt, 13).to_double())
    m["aggregate_limit_minor"] = Json::number(agg_limit.to_double())
    m["aggregate_remaining_minor"] = Json::number(rem.to_double())
    m["in_coverage_window"] = Json::boolean(in_window)
    m["match_status"] = Json::string(match_status)
    m["auto_denied"] = Json::boolean(false) // NEVER auto-denied!
    m["manual_review_required"] = Json::boolean(
      !in_window || !warnings.is_empty(),
    )
    m["warnings"] = Json::array(warn_json)
    candidates.push(Json::object(m))
  }
  p_stmt.finalize() catch { _ => () }

  let res : Map[String, Json] = Map([])
  res["incident_id"] = Json::string(incident_id)
  res["incident_code"] = Json::string(inc_code)
  res["incident_title"] = Json::string(inc_title)
  res["occurred_at"] = Json::string(occurred_at)
  res["currency"] = Json::string(inc_currency)
  res["in_window_candidate_count"] = Json::number(in_window_count.to_double())
  res["multi_policy_note"] = Json::string(
    if in_window_count > 1 {
      "检测到多张保单覆盖事发期间，同一事故可发起多笔索赔但须记录分摊方案并经专业确认，不可简单重复累计赔付。"
    } else {
      "保单匹配结果仅供参考，期外或晚报/除外情形仅标待专业确认，系统绝不自动拒赔。"
    },
  )
  res["candidates"] = Json::array(candidates)
  Json::object(res)
}

///|
/// POST /api/claims (createInsuranceClaim)
/// Allows creating claims even when policy is expired (if incident occurred in term)
/// OR even when incident is outside term (flagged as outside_coverage_manual_review, never auto-denied!).
pub fn Store::create_claim(
  self : Store,
  user : AuthUser,
  body : Map[String, Json],
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.is_handler && !user.is_admin {
    raise @plugin_kit.Forbidden("当前角色无权发起理赔案件")
  }
  let incident_id = j_str(body, "incident_id")
  let coverage_id = j_str(body, "coverage_id")
  let claim_code = {
    let c = j_str(body, "claim_code")
    if c == "" { "LP-" + (@plugin_kit.now_ms() % 1000000L).to_string() } else { c }
  }
  let allocation_notes = j_str(body, "allocation_notes")
  let owner_id = {
    let o = j_int(body, "owner_id")
    if o > 0 { o } else { user.userid }
  }
  let owner_name = {
    let n = j_str(body, "owner_name")
    if n == "" { user.nickname } else { n }
  }

  if incident_id == "" || coverage_id == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_REQUIRED_FIELDS",
      "必须指定事故与对应保单险别",
    )
  }

  // Load incident & coverage + policy_term
  let i_stmt = prepare_stmt(
    self.conn,
    "SELECT occurred_at, reported_at FROM incidents WHERE workspace_id = ?1 AND domain_id = ?2 AND id = ?3",
  )
  bind_str(i_stmt, 1, DEFAULT_WORKSPACE)
  bind_str(i_stmt, 2, DEFAULT_DOMAIN)
  bind_str(i_stmt, 3, incident_id)
  if !step_row(i_stmt) {
    i_stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定事故记录")
  }
  let occurred_at = col_str(i_stmt, 0)
  let reported_at = col_str(i_stmt, 1)
  i_stmt.finalize() catch { _ => () }

  let c_stmt = prepare_stmt(
    self.conn,
    "SELECT p.insurer, p.start_at, p.end_at, p.status, p.report_window_hours FROM coverages c JOIN policy_terms p ON p.id = c.policy_term_id WHERE c.workspace_id = ?1 AND c.domain_id = ?2 AND c.id = ?3",
  )
  bind_str(c_stmt, 1, DEFAULT_WORKSPACE)
  bind_str(c_stmt, 2, DEFAULT_DOMAIN)
  bind_str(c_stmt, 3, coverage_id)
  if !step_row(c_stmt) {
    c_stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定保单险别")
  }
  let insurer = col_str(c_stmt, 0)
  let start_at = col_str(c_stmt, 1)
  let end_at = col_str(c_stmt, 2)
  let p_status = col_str(c_stmt, 3)
  let rep_win = col_int(c_stmt, 4)
  c_stmt.finalize() catch { _ => () }

  let (_in_window, match_status, warnings) = evaluate_coverage_window(
    occurred_at,
    reported_at,
    start_at,
    end_at,
    p_status,
    rep_win,
  )
  let notes_buf = StringBuilder::new()
  for idx, w in warnings {
    if idx > 0 {
      notes_buf.write_string("；")
    }
    notes_buf.write_string(w)
  }
  let check_notes = notes_buf.to_string()

  let cid = next_id("clm")
  let now = @plugin_kit.now_iso()
  let loss_items = j_arr(body, "loss_items")

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let stmt = prepare_stmt(
      self.conn,
      "INSERT INTO claims(id, workspace_id, domain_id, claim_code, incident_id, coverage_id, insurer, coverage_check_status, coverage_check_notes, allocation_notes, owner_id, owner_name, status, created_by, created_by_name, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 'draft', ?13, ?14, ?15, ?15, 1)",
    )
    bind_str(stmt, 1, cid)
    bind_str(stmt, 2, DEFAULT_WORKSPACE)
    bind_str(stmt, 3, DEFAULT_DOMAIN)
    bind_str(stmt, 4, claim_code)
    bind_str(stmt, 5, incident_id)
    bind_str(stmt, 6, coverage_id)
    bind_str(stmt, 7, insurer)
    bind_str(stmt, 8, match_status)
    bind_str(stmt, 9, check_notes)
    bind_str(stmt, 10, allocation_notes)
    bind_int(stmt, 11, owner_id)
    bind_str(stmt, 12, owner_name)
    bind_int(stmt, 13, user.userid)
    bind_str(stmt, 14, user.nickname)
    bind_str(stmt, 15, now)
    let _ = stmt.step() catch {
      e => {
        stmt.finalize() catch { _ => () }
        raise @plugin_kit.Conflict(
          "CLAIM_CODE_EXISTS",
          "理赔案件号 \{claim_code} 已存在: \{@debug.to_string(e)}",
        )
      }
    }
    stmt.finalize() catch { _ => () }

    // Update incident status to claimed
    let ui_stmt = prepare_stmt(
      self.conn,
      "UPDATE incidents SET status = 'claimed', updated_at = ?1, row_version = row_version + 1 WHERE id = ?2 AND status IN ('draft','open')",
    )
    bind_str(ui_stmt, 1, now)
    bind_str(ui_stmt, 2, incident_id)
    step_and_finalize(ui_stmt)

    // Insert optional initial loss items
    for item in loss_items {
      match item {
        Object(lm) => {
          let cat = {
            let v = j_str(lm, "category")
            if v == "" { "general" } else { v }
          }
          let claimed = j_int64(lm, "claimed_minor")
          let eligible = j_int64(lm, "eligible_minor", default_val=claimed)
          let l_stmt = prepare_stmt(
            self.conn,
            "INSERT INTO claim_loss_items(id, workspace_id, domain_id, claim_id, category, description, claimed_minor, eligible_minor, evidence_ref, created_at, updated_at, row_version) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10, 1)",
          )
          bind_str(l_stmt, 1, next_id("li"))
          bind_str(l_stmt, 2, DEFAULT_WORKSPACE)
          bind_str(l_stmt, 3, DEFAULT_DOMAIN)
          bind_str(l_stmt, 4, cid)
          bind_str(l_stmt, 5, cat)
          bind_str(l_stmt, 6, j_str(lm, "description"))
          bind_int64(l_stmt, 7, claimed)
          bind_int64(l_stmt, 8, eligible)
          bind_str(l_stmt, 9, j_str(lm, "evidence_ref"))
          bind_str(l_stmt, 10, now)
          step_and_finalize(l_stmt)
        }
        _ => ()
      }
    }

    self.write_audit(
      user,
      "create_claim",
      "claim",
      cid,
      before_version=0,
      after_version=1,
      reason="创建理赔案件 \{claim_code}（保障匹配：\{match_status}）",
      request_id=request_id,
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.get_claim(user, cid)
}

///|
/// List claims with financial summary, privacy-safe projection, and keyword/status filter.
pub fn Store::list_claims(
  self : Store,
  user : AuthUser,
  status~ : String = "",
  policy_id~ : String = "",
  keyword~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT c.id, c.claim_code, c.incident_id, i.code, i.title, i.occurred_at, c.coverage_id, cv.coverage_type, cv.coverage_name, p.id, p.policy_code, p.term_no, p.currency, c.insurer, c.external_case_no, c.coverage_check_status, c.coverage_check_notes, c.owner_id, c.owner_name, c.status, c.closure_type, c.closure_reason, c.updated_at, c.row_version FROM claims c JOIN incidents i ON i.id = c.incident_id JOIN coverages cv ON cv.id = c.coverage_id JOIN policy_terms p ON p.id = cv.policy_term_id WHERE c.workspace_id = ?1 AND c.domain_id = ?2 ORDER BY c.updated_at DESC",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE)
  bind_str(stmt, 2, DEFAULT_DOMAIN)
  let st_f = status.trim().to_owned().to_lower()
  let pol_f = policy_id.trim().to_owned()
  let kw = keyword.trim().to_owned().to_lower()
  let items : Array[Json] = []
  while step_row(stmt) {
    let cid = col_str(stmt, 0)
    let ccode = col_str(stmt, 1)
    let icode = col_str(stmt, 3)
    let ititle = col_str(stmt, 4)
    let pid = col_str(stmt, 9)
    let pcode = col_str(stmt, 10)
    let ext_no = col_str(stmt, 14)
    let cstatus = col_str(stmt, 19)
    if st_f != "" && st_f != "all" && cstatus != st_f {
      continue
    }
    if pol_f != "" && pol_f != "all" && pid != pol_f {
      continue
    }
    if kw != "" {
      let hay = (ccode + " " + icode + " " + ititle + " " + pcode + " " + ext_no).to_lower()
      if !hay.contains(kw) {
        continue
      }
    }
    let fin = self.get_claim_financials(cid)
    // Sum eligible loss
    let ls = prepare_stmt(
      self.conn,
      "SELECT COALESCE(SUM(claimed_minor), 0), COALESCE(SUM(eligible_minor), 0) FROM claim_loss_items WHERE claim_id = ?1",
    )
    bind_str(ls, 1, cid)
    let mut claimed_sum = 0L
    let mut eligible_sum = 0L
    if step_row(ls) {
      claimed_sum = col_int64(ls, 0)
      eligible_sum = col_int64(ls, 1)
    }
    ls.finalize() catch { _ => () }

    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(cid)
    m["claim_code"] = Json::string(ccode)
    m["incident_id"] = Json::string(col_str(stmt, 2))
    m["incident_code"] = Json::string(icode)
    m["incident_title"] = Json::string(ititle)
    m["occurred_at"] = Json::string(col_str(stmt, 5))
    m["coverage_id"] = Json::string(col_str(stmt, 6))
    m["coverage_type"] = Json::string(col_str(stmt, 7))
    m["coverage_name"] = Json::string(col_str(stmt, 8))
    m["policy_term_id"] = Json::string(pid)
    m["policy_code"] = Json::string(pcode)
    m["term_no"] = Json::number(col_int(stmt, 11).to_double())
    m["currency"] = Json::string(col_str(stmt, 12))
    m["insurer"] = Json::string(col_str(stmt, 13))
    m["external_case_no"] = Json::string(ext_no)
    m["coverage_check_status"] = Json::string(col_str(stmt, 15))
    m["coverage_check_notes"] = Json::string(col_str(stmt, 16))
    m["owner_id"] = Json::number(col_int(stmt, 17).to_double())
    m["owner_name"] = Json::string(col_str(stmt, 18))
    m["status"] = Json::string(cstatus)
    m["closure_type"] = Json::string(col_str(stmt, 20))
    m["closure_reason"] = Json::string(col_str(stmt, 21))
    m["claimed_minor"] = Json::number(claimed_sum.to_double())
    m["eligible_minor"] = Json::number(eligible_sum.to_double())
    m["financials"] = fin.to_json()
    m["updated_at"] = Json::string(col_str(stmt, 22))
    m["version"] = Json::number(col_int(stmt, 23).to_double())
    let _ = user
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
/// GET /api/claims/{id} (getInsuranceClaim)
/// Full claim detail with strict server-side privacy filtering (IN-07):
/// Unauthorized users & AI callers NEVER see injury summaries, beneficiary details,
/// sensitive documents, or even counts of hidden sensitive attachments!
pub fn Store::get_claim(
  self : Store,
  user : AuthUser,
  claim_id : String,
) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT c.id, c.claim_code, c.incident_id, i.code, i.title, i.occurred_at, i.reported_at, i.location_redacted, i.subject_ref, i.cause_summary, i.has_injury, i.injury_summary_sensitive, c.coverage_id, cv.coverage_type, cv.coverage_name, cv.per_event_limit_minor, cv.aggregate_limit_minor, cv.deductible_json, cv.payout_ratio_scaled, p.id, p.policy_code, p.term_no, p.policy_name, p.currency, p.status, p.beneficiary_sensitive, c.insurer, c.external_case_no, c.report_channel, c.report_evidence_ref, c.coverage_check_status, c.coverage_check_notes, c.allocation_notes, c.owner_id, c.owner_name, c.status, c.closure_type, c.closure_reason, c.closed_at, c.closed_by_name, c.created_at, c.updated_at, c.row_version FROM claims c JOIN incidents i ON i.id = c.incident_id JOIN coverages cv ON cv.id = c.coverage_id JOIN policy_terms p ON p.id = cv.policy_term_id WHERE c.workspace_id = ?1 AND c.domain_id = ?2 AND c.id = ?3",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE)
  bind_str(stmt, 2, DEFAULT_DOMAIN)
  bind_str(stmt, 3, claim_id)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定理赔案件")
  }
  let can_privacy = user.has_privacy_access && !user.is_ai
  let cov_id = col_str(stmt, 12)
  let agg_limit = col_int64(stmt, 16)
  let cstatus = col_str(stmt, 35)
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(col_str(stmt, 0))
  m["claim_code"] = Json::string(col_str(stmt, 1))
  m["incident_id"] = Json::string(col_str(stmt, 2))
  m["incident_code"] = Json::string(col_str(stmt, 3))
  m["incident_title"] = Json::string(col_str(stmt, 4))
  m["occurred_at"] = Json::string(col_str(stmt, 5))
  m["reported_at"] = Json::string(col_str(stmt, 6))
  m["location_redacted"] = Json::string(col_str(stmt, 7))
  m["subject_ref"] = Json::string(col_str(stmt, 8))
  m["cause_summary"] = Json::string(col_str(stmt, 9))
  if can_privacy {
    m["has_injury"] = Json::boolean(col_bool(stmt, 10))
    m["injury_summary"] = Json::string(col_str(stmt, 11))
    m["beneficiary_info"] = Json::string(col_str(stmt, 25))
    m["privacy_redacted"] = Json::boolean(false)
  } else {
    m["privacy_redacted"] = Json::boolean(true)
  }
  m["coverage_id"] = Json::string(cov_id)
  m["coverage_type"] = Json::string(col_str(stmt, 13))
  m["coverage_name"] = Json::string(col_str(stmt, 14))
  m["per_event_limit_minor"] = Json::number(col_int64(stmt, 15).to_double())
  m["aggregate_limit_minor"] = Json::number(agg_limit.to_double())
  m["deductible_json"] = @json.parse(col_str(stmt, 17)) catch { _ => Json::object(Map([])) }
  m["payout_ratio_scaled"] = Json::number(col_int64(stmt, 18).to_double())
  m["policy_term_id"] = Json::string(col_str(stmt, 19))
  m["policy_code"] = Json::string(col_str(stmt, 20))
  m["term_no"] = Json::number(col_int(stmt, 21).to_double())
  m["policy_name"] = Json::string(col_str(stmt, 22))
  m["currency"] = Json::string(col_str(stmt, 23))
  m["policy_status"] = Json::string(col_str(stmt, 24))
  m["insurer"] = Json::string(col_str(stmt, 26))
  m["external_case_no"] = Json::string(col_str(stmt, 27))
  m["report_channel"] = Json::string(col_str(stmt, 28))
  m["report_evidence_ref"] = Json::string(col_str(stmt, 29))
  m["coverage_check_status"] = Json::string(col_str(stmt, 30))
  m["coverage_check_notes"] = Json::string(col_str(stmt, 31))
  m["allocation_notes"] = Json::string(col_str(stmt, 32))
  m["owner_id"] = Json::number(col_int(stmt, 33).to_double())
  m["owner_name"] = Json::string(col_str(stmt, 34))
  m["status"] = Json::string(cstatus)
  m["closure_type"] = Json::string(col_str(stmt, 36))
  m["closure_reason"] = Json::string(col_str(stmt, 37))
  m["closed_at"] = Json::string(col_str(stmt, 38))
  m["closed_by_name"] = Json::string(col_str(stmt, 39))
  m["created_at"] = Json::string(col_str(stmt, 40))
  m["updated_at"] = Json::string(col_str(stmt, 41))
  m["version"] = Json::number(col_int(stmt, 42).to_double())
  stmt.finalize() catch { _ => () }

  let used = self.get_coverage_used_minor(cov_id)
  m["coverage_aggregate_used_minor"] = Json::number(used.to_double())
  m["coverage_aggregate_remaining_minor"] = Json::number(
    (if agg_limit > used { agg_limit - used } else { 0L }).to_double(),
  )
  m["financials"] = self.get_claim_financials(claim_id).to_json()

  // Loss items
  let li_stmt = prepare_stmt(
    self.conn,
    "SELECT id, category, description, claimed_minor, eligible_minor, evidence_ref FROM claim_loss_items WHERE claim_id = ?1 ORDER BY created_at ASC",
  )
  bind_str(li_stmt, 1, claim_id)
  let loss_items : Array[Json] = []
  let mut eligible_total = 0L
  while step_row(li_stmt) {
    let el = col_int64(li_stmt, 4)
    eligible_total = eligible_total + el
    let lm : Map[String, Json] = Map([])
    lm["id"] = Json::string(col_str(li_stmt, 0))
    lm["category"] = Json::string(col_str(li_stmt, 1))
    lm["description"] = Json::string(col_str(li_stmt, 2))
    lm["claimed_minor"] = Json::number(col_int64(li_stmt, 3).to_double())
    lm["eligible_minor"] = Json::number(el.to_double())
    lm["evidence_ref"] = Json::string(col_str(li_stmt, 5))
    loss_items.push(Json::object(lm))
  }
  li_stmt.finalize() catch { _ => () }
  m["loss_items"] = Json::array(loss_items)
  m["eligible_minor"] = Json::number(eligible_total.to_double())

  // Documents (IN-07: strictly filter out sensitive documents when !can_privacy; do NOT leak hidden count!)
  let d_stmt = prepare_stmt(
    self.conn,
    "SELECT id, requirement_key, title, revision_no, copy_type, file_id, file_name, file_sha256, classification, status, uploaded_by, uploaded_by_name, checked_by, checked_by_name, checked_at, check_notes, created_at, row_version FROM claim_documents WHERE claim_id = ?1 ORDER BY requirement_key ASC, revision_no ASC",
  )
  bind_str(d_stmt, 1, claim_id)
  let docs : Array[Json] = []
  while step_row(d_stmt) {
    let cls = col_str(d_stmt, 8)
    if is_sensitive_classification(cls) && !can_privacy {
      continue
    }
    let dm : Map[String, Json] = Map([])
    dm["id"] = Json::string(col_str(d_stmt, 0))
    dm["requirement_key"] = Json::string(col_str(d_stmt, 1))
    dm["title"] = Json::string(col_str(d_stmt, 2))
    dm["revision_no"] = Json::number(col_int(d_stmt, 3).to_double())
    dm["copy_type"] = Json::string(col_str(d_stmt, 4))
    dm["file_id"] = Json::string(col_str(d_stmt, 5))
    dm["file_name"] = Json::string(col_str(d_stmt, 6))
    dm["file_sha256"] = Json::string(col_str(d_stmt, 7))
    dm["classification"] = Json::string(cls)
    dm["status"] = Json::string(col_str(d_stmt, 9))
    dm["uploaded_by"] = Json::number(col_int(d_stmt, 10).to_double())
    dm["uploaded_by_name"] = Json::string(col_str(d_stmt, 11))
    dm["checked_by"] = Json::number(col_int(d_stmt, 12).to_double())
    dm["checked_by_name"] = Json::string(col_str(d_stmt, 13))
    dm["checked_at"] = Json::string(col_str(d_stmt, 14))
    dm["check_notes"] = Json::string(col_str(d_stmt, 15))
    dm["created_at"] = Json::string(col_str(d_stmt, 16))
    dm["version"] = Json::number(col_int(d_stmt, 17).to_double())
    docs.push(Json::object(dm))
  }
  d_stmt.finalize() catch { _ => () }
  m["documents"] = Json::array(docs)

  // Submissions (immutable manifests)
  let sub_stmt = prepare_stmt(
    self.conn,
    "SELECT id, submitted_at, channel, external_receipt, manifest_json, notes, submitted_by_name FROM submissions WHERE claim_id = ?1 ORDER BY submitted_at ASC",
  )
  bind_str(sub_stmt, 1, claim_id)
  let subs : Array[Json] = []
  while step_row(sub_stmt) {
    let sm : Map[String, Json] = Map([])
    sm["id"] = Json::string(col_str(sub_stmt, 0))
    sm["submitted_at"] = Json::string(col_str(sub_stmt, 1))
    sm["channel"] = Json::string(col_str(sub_stmt, 2))
    sm["external_receipt"] = Json::string(col_str(sub_stmt, 3))
    sm["manifest"] = @json.parse(col_str(sub_stmt, 4)) catch { _ => Json::array([]) }
    sm["notes"] = Json::string(col_str(sub_stmt, 5))
    sm["submitted_by_name"] = Json::string(col_str(sub_stmt, 6))
    subs.push(Json::object(sm))
  }
  sub_stmt.finalize() catch { _ => () }
  m["submissions"] = Json::array(subs)

  // Supplement requests
  let sup_stmt = prepare_stmt(
    self.conn,
    "SELECT id, external_key, received_at, due_at, timezone, insurer_message, requested_items_json, status FROM supplement_requests WHERE claim_id = ?1 ORDER BY received_at DESC",
  )
  bind_str(sup_stmt, 1, claim_id)
  let sups : Array[Json] = []
  while step_row(sup_stmt) {
    let sm : Map[String, Json] = Map([])
    sm["id"] = Json::string(col_str(sup_stmt, 0))
    sm["external_key"] = Json::string(col_str(sup_stmt, 1))
    sm["received_at"] = Json::string(col_str(sup_stmt, 2))
    sm["due_at"] = Json::string(col_str(sup_stmt, 3))
    sm["timezone"] = Json::string(col_str(sup_stmt, 4))
    sm["insurer_message"] = Json::string(col_str(sup_stmt, 5))
    sm["requested_items"] = @json.parse(col_str(sup_stmt, 6)) catch { _ => Json::array([]) }
    sm["status"] = Json::string(col_str(sup_stmt, 7))
    sups.push(Json::object(sm))
  }
  sup_stmt.finalize() catch { _ => () }
  m["supplements"] = Json::array(sups)

  // Deadlines
  let dl_stmt = prepare_stmt(
    self.conn,
    "SELECT id, kind, title, original_due_at, due_at, timezone, holiday_rule, rule_basis, verified_by_name, last_verified_on, status, extension_history_json, row_version FROM claim_deadlines WHERE claim_id = ?1 ORDER BY due_at ASC",
  )
  bind_str(dl_stmt, 1, claim_id)
  let dls : Array[Json] = []
  while step_row(dl_stmt) {
    let dlm : Map[String, Json] = Map([])
    dlm["id"] = Json::string(col_str(dl_stmt, 0))
    dlm["kind"] = Json::string(col_str(dl_stmt, 1))
    dlm["title"] = Json::string(col_str(dl_stmt, 2))
    dlm["original_due_at"] = Json::string(col_str(dl_stmt, 3))
    dlm["due_at"] = Json::string(col_str(dl_stmt, 4))
    dlm["timezone"] = Json::string(col_str(dl_stmt, 5))
    dlm["holiday_rule"] = Json::string(col_str(dl_stmt, 6))
    dlm["rule_basis"] = Json::string(col_str(dl_stmt, 7))
    dlm["verified_by_name"] = Json::string(col_str(dl_stmt, 8))
    dlm["last_verified_on"] = Json::string(col_str(dl_stmt, 9))
    dlm["status"] = Json::string(col_str(dl_stmt, 10))
    dlm["extension_history"] = @json.parse(col_str(dl_stmt, 11)) catch { _ => Json::array([]) }
    dlm["version"] = Json::number(col_int(dl_stmt, 12).to_double())
    dls.push(Json::object(dlm))
  }
  dl_stmt.finalize() catch { _ => () }
  m["deadlines"] = Json::array(dls)

  // Latest estimates
  let est_stmt = prepare_stmt(
    self.conn,
    "SELECT id, calc_version, terms_snapshot, result_json, manual_required, created_by_name, created_at FROM estimates WHERE claim_id = ?1 ORDER BY created_at DESC LIMIT 5",
  )
  bind_str(est_stmt, 1, claim_id)
  let ests : Array[Json] = []
  while step_row(est_stmt) {
    let em : Map[String, Json] = Map([])
    em["id"] = Json::string(col_str(est_stmt, 0))
    em["calc_version"] = Json::string(col_str(est_stmt, 1))
    em["terms_snapshot"] = @json.parse(col_str(est_stmt, 2)) catch { _ => Json::object(Map([])) }
    em["result"] = @json.parse(col_str(est_stmt, 3)) catch { _ => Json::object(Map([])) }
    em["manual_required"] = Json::boolean(col_bool(est_stmt, 4))
    em["created_by_name"] = Json::string(col_str(est_stmt, 5))
    em["created_at"] = Json::string(col_str(est_stmt, 6))
    ests.push(Json::object(em))
  }
  est_stmt.finalize() catch { _ => () }
  m["estimates"] = Json::array(ests)

  // Settlements
  let stl_stmt = prepare_stmt(
    self.conn,
    "SELECT id, revision_no, approved_minor, fee_minor, currency, insurer_document_id, deductions_json, reason, drafted_by, drafted_by_name, confirmed_by, confirmed_by_name, confirmed_at, exception_reason, status, created_at, row_version FROM settlements WHERE claim_id = ?1 ORDER BY revision_no DESC",
  )
  bind_str(stl_stmt, 1, claim_id)
  let stls : Array[Json] = []
  while step_row(stl_stmt) {
    let sm : Map[String, Json] = Map([])
    sm["id"] = Json::string(col_str(stl_stmt, 0))
    sm["revision_no"] = Json::number(col_int(stl_stmt, 1).to_double())
    sm["approved_minor"] = Json::number(col_int64(stl_stmt, 2).to_double())
    sm["fee_minor"] = Json::number(col_int64(stl_stmt, 3).to_double())
    sm["currency"] = Json::string(col_str(stl_stmt, 4))
    sm["insurer_document_id"] = Json::string(col_str(stl_stmt, 5))
    sm["deductions"] = @json.parse(col_str(stl_stmt, 6)) catch { _ => Json::array([]) }
    sm["reason"] = Json::string(col_str(stl_stmt, 7))
    sm["drafted_by"] = Json::number(col_int(stl_stmt, 8).to_double())
    sm["drafted_by_name"] = Json::string(col_str(stl_stmt, 9))
    sm["confirmed_by"] = Json::number(col_int(stl_stmt, 10).to_double())
    sm["confirmed_by_name"] = Json::string(col_str(stl_stmt, 11))
    sm["confirmed_at"] = Json::string(col_str(stl_stmt, 12))
    sm["exception_reason"] = Json::string(col_str(stl_stmt, 13))
    sm["status"] = Json::string(col_str(stl_stmt, 14))
    sm["created_at"] = Json::string(col_str(stl_stmt, 15))
    sm["version"] = Json::number(col_int(stl_stmt, 16).to_double())
    stls.push(Json::object(sm))
  }
  stl_stmt.finalize() catch { _ => () }
  m["settlements"] = Json::array(stls)

  // Receipts
  let rcp_stmt = prepare_stmt(
    self.conn,
    "SELECT id, settlement_id, source_key, bank_reference, received_on, currency, amount_minor, kind, reverses_receipt_id, evidence_ref, reason, recorded_by, recorded_by_name, confirmed_by, confirmed_by_name, confirmed_at, status, row_version FROM receipts WHERE claim_id = ?1 ORDER BY created_at DESC",
  )
  bind_str(rcp_stmt, 1, claim_id)
  let rcps : Array[Json] = []
  while step_row(rcp_stmt) {
    let rm : Map[String, Json] = Map([])
    rm["id"] = Json::string(col_str(rcp_stmt, 0))
    rm["settlement_id"] = Json::string(col_str(rcp_stmt, 1))
    rm["source_key"] = Json::string(col_str(rcp_stmt, 2))
    rm["bank_reference"] = Json::string(col_str(rcp_stmt, 3))
    rm["received_on"] = Json::string(col_str(rcp_stmt, 4))
    rm["currency"] = Json::string(col_str(rcp_stmt, 5))
    rm["amount_minor"] = Json::number(col_int64(rcp_stmt, 6).to_double())
    rm["kind"] = Json::string(col_str(rcp_stmt, 7))
    rm["reverses_receipt_id"] = Json::string(col_str(rcp_stmt, 8))
    rm["evidence_ref"] = Json::string(col_str(rcp_stmt, 9))
    rm["reason"] = Json::string(col_str(rcp_stmt, 10))
    rm["recorded_by"] = Json::number(col_int(rcp_stmt, 11).to_double())
    rm["recorded_by_name"] = Json::string(col_str(rcp_stmt, 12))
    rm["confirmed_by"] = Json::number(col_int(rcp_stmt, 13).to_double())
    rm["confirmed_by_name"] = Json::string(col_str(rcp_stmt, 14))
    rm["confirmed_at"] = Json::string(col_str(rcp_stmt, 15))
    rm["status"] = Json::string(col_str(rcp_stmt, 16))
    rm["version"] = Json::number(col_int(rcp_stmt, 17).to_double())
    rcps.push(Json::object(rm))
  }
  rcp_stmt.finalize() catch { _ => () }
  m["receipts"] = Json::array(rcps)

  // Disputes & Reopens
  let dsp_stmt = prepare_stmt(
    self.conn,
    "SELECT id, dispute_type, reason, external_case_ref, next_deadline_at, status, opened_by_name, created_at FROM claim_disputes WHERE claim_id = ?1 ORDER BY created_at DESC",
  )
  bind_str(dsp_stmt, 1, claim_id)
  let dsps : Array[Json] = []
  while step_row(dsp_stmt) {
    let dm : Map[String, Json] = Map([])
    dm["id"] = Json::string(col_str(dsp_stmt, 0))
    dm["dispute_type"] = Json::string(col_str(dsp_stmt, 1))
    dm["reason"] = Json::string(col_str(dsp_stmt, 2))
    dm["external_case_ref"] = Json::string(col_str(dsp_stmt, 3))
    dm["next_deadline_at"] = Json::string(col_str(dsp_stmt, 4))
    dm["status"] = Json::string(col_str(dsp_stmt, 5))
    dm["opened_by_name"] = Json::string(col_str(dsp_stmt, 6))
    dm["created_at"] = Json::string(col_str(dsp_stmt, 7))
    dsps.push(Json::object(dm))
  }
  dsp_stmt.finalize() catch { _ => () }
  m["disputes"] = Json::array(dsps)

  let ro_stmt = prepare_stmt(
    self.conn,
    "SELECT id, previous_closure_type, previous_closure_reason, new_evidence_ref, reason, approved_by_name, created_at FROM claim_reopens WHERE claim_id = ?1 ORDER BY created_at DESC",
  )
  bind_str(ro_stmt, 1, claim_id)
  let ros : Array[Json] = []
  while step_row(ro_stmt) {
    let rm : Map[String, Json] = Map([])
    rm["id"] = Json::string(col_str(ro_stmt, 0))
    rm["previous_closure_type"] = Json::string(col_str(ro_stmt, 1))
    rm["previous_closure_reason"] = Json::string(col_str(ro_stmt, 2))
    rm["new_evidence_ref"] = Json::string(col_str(ro_stmt, 3))
    rm["reason"] = Json::string(col_str(ro_stmt, 4))
    rm["approved_by_name"] = Json::string(col_str(ro_stmt, 5))
    rm["created_at"] = Json::string(col_str(ro_stmt, 6))
    ros.push(Json::object(rm))
  }
  ro_stmt.finalize() catch { _ => () }
  m["reopens"] = Json::array(ros)

  // Allowed actions
  let allowed : Array[Json] = []
  if !user.is_ai {
    if cstatus == "draft" && user.is_handler {
      allowed.push(Json::string("report"))
    }
    if cstatus != "closed" && cstatus != "withdrawn" && user.is_handler {
      allowed.push(Json::string("add_document"))
      allowed.push(Json::string("submit"))
      allowed.push(Json::string("estimate"))
      allowed.push(Json::string("record_settlement"))
      allowed.push(Json::string("record_receipt"))
      allowed.push(Json::string("open_dispute"))
    }
    if cstatus != "closed" && (user.is_reviewer || user.is_admin) {
      allowed.push(Json::string("close"))
    }
    if cstatus == "closed" && (user.is_reviewer || user.is_admin) {
      allowed.push(Json::string("reopen"))
    }
  }
  m["allowed_actions"] = Json::array(allowed)
  Json::object(m)
}

///|
/// POST /api/claims/{id}/report (recordInsuranceReport)
pub fn Store::record_report(
  self : Store,
  user : AuthUser,
  claim_id : String,
  body : Map[String, Json],
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.is_handler && !user.is_admin {
    raise @plugin_kit.Forbidden("无权登记保险报案")
  }
  let external_case_no = j_str(body, "external_case_no")
  let report_channel = j_str(body, "report_channel")
  let report_evidence_ref = j_str(body, "report_evidence_ref")
  if external_case_no == "" {
    raise @plugin_kit.BadRequest("MISSING_EXTERNAL_CASE_NO", "必须填写保险人外部报案号")
  }

  let stmt = prepare_stmt(
    self.conn,
    "SELECT status, row_version FROM claims WHERE workspace_id = ?1 AND domain_id = ?2 AND id = ?3",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE)
  bind_str(stmt, 2, DEFAULT_DOMAIN)
  bind_str(stmt, 3, claim_id)
  if !step_row(stmt) {
    stmt.finalize() catch { _ => () }
    raise @plugin_kit.NotFound("未找到指定理赔案件")
  }
  let cur_status = col_str(stmt, 0)
  let cur_ver = col_int(stmt, 1)
  stmt.finalize() catch { _ => () }

  let next_status = if cur_status == "draft" { "reported" } else { cur_status }
  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let u_stmt = prepare_stmt(
      self.conn,
      "UPDATE claims SET external_case_no = ?1, report_channel = ?2, report_evidence_ref = ?3, status = ?4, updated_at = ?5, row_version = row_version + 1 WHERE id = ?6 AND row_version = ?7",
    )
    bind_str(u_stmt, 1, external_case_no)
    bind_str(u_stmt, 2, report_channel)
    bind_str(u_stmt, 3, report_evidence_ref)
    bind_str(u_stmt, 4, next_status)
    bind_str(u_stmt, 5, now)
    bind_str(u_stmt, 6, claim_id)
    bind_int(u_stmt, 7, cur_ver)
    let _ = u_stmt.step() catch {
      e => {
        u_stmt.finalize() catch { _ => () }
        raise @plugin_kit.Conflict(
          "DUPLICATE_EXTERNAL_CASE_NO",
          "同保险人下外部案号 \{external_case_no} 已存在: \{@debug.to_string(e)}",
        )
      }
    }
    u_stmt.finalize() catch { _ => () }
    self.write_audit(
      user,
      "record_report",
      "claim",
      claim_id,
      before_version=cur_ver,
      after_version=cur_ver + 1,
      reason="登记报案号 \{external_case_no}",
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
/// DELETE /api/drafts/{kind}/{id} (deleteDraft, C5 whitelist)
pub fn Store::delete_draft(
  self : Store,
  user : AuthUser,
  kind : String,
  id : String,
  request_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if !user.is_handler && !user.is_admin {
    raise @plugin_kit.Forbidden("无权删除草稿")
  }
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    match kind {
      "policy_term" => {
        let s = prepare_stmt(self.conn, "SELECT status FROM policy_terms WHERE id = ?1")
        bind_str(s, 1, id)
        if !step_row(s) {
          s.finalize() catch { _ => () }
          raise @plugin_kit.NotFound("未找到指定保单草稿")
        }
        let st = col_str(s, 0)
        s.finalize() catch { _ => () }
        if st != "draft" {
          raise @plugin_kit.Conflict("NOT_DRAFT", "仅允许删除未生效草稿，生效或已核对保单不可删除")
        }
        let d1 = prepare_stmt(self.conn, "DELETE FROM coverages WHERE policy_term_id = ?1")
        bind_str(d1, 1, id)
        step_and_finalize(d1)
        let d2 = prepare_stmt(self.conn, "DELETE FROM policy_terms WHERE id = ?1")
        bind_str(d2, 1, id)
        step_and_finalize(d2)
      }
      "claim_document" => {
        let s = prepare_stmt(self.conn, "SELECT status FROM claim_documents WHERE id = ?1")
        bind_str(s, 1, id)
        if !step_row(s) {
          s.finalize() catch { _ => () }
          raise @plugin_kit.NotFound("未找到指定材料草稿")
        }
        let st = col_str(s, 0)
        s.finalize() catch { _ => () }
        if st != "draft" {
          raise @plugin_kit.Conflict("NOT_DRAFT", "已核验或已提交的理赔材料不可删除，请上传新修订版")
        }
        let d = prepare_stmt(self.conn, "DELETE FROM claim_documents WHERE id = ?1")
        bind_str(d, 1, id)
        step_and_finalize(d)
      }
      "claim" => {
        let s = prepare_stmt(self.conn, "SELECT status FROM claims WHERE id = ?1")
        bind_str(s, 1, id)
        if !step_row(s) {
          s.finalize() catch { _ => () }
          raise @plugin_kit.NotFound("未找到指定案件草稿")
        }
        let st = col_str(s, 0)
        s.finalize() catch { _ => () }
        if st != "draft" {
          raise @plugin_kit.Conflict("NOT_DRAFT", "已报案或进入理赔流程的案件不可删除，请走撤案结案流程")
        }
        let d = prepare_stmt(self.conn, "DELETE FROM claims WHERE id = ?1")
        bind_str(d, 1, id)
        step_and_finalize(d)
      }
      _ =>
        raise @plugin_kit.BadRequest(
          "INVALID_DRAFT_KIND",
          "不支持的草稿类型白名单：\{kind}",
        )
    }
    self.write_audit(
      user,
      "delete_draft",
      kind,
      id,
      reason="删除未引用草稿",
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
  res["deleted"] = Json::boolean(true)
  res["kind"] = Json::string(kind)
  res["id"] = Json::string(id)
  Json::object(res)
}
