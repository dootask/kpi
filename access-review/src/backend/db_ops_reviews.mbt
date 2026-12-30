///|
/// Campaigns, review routing, individual & batch decisions, self-review prohibition (AR-02),
/// high-risk individual confirmation & two-stage conflict queue (AR-03), close gate (AR-05),
/// and time-boxed exception expiry sweep (AR-07).

///|
struct EffectiveGrantGroup {
  primary_grant_id : String
  effective_key : String
  principal_id : String
  entitlement_id : String
  external_account_id : String
  display_name : String
  principal_type : String
  host_user_id : Int32
  owner_id : Int32
  owner_name : String
  employment_status : String
  resource_key : String
  permission_key : String
  entitlement_title : String
  risk_level : String
  resource_owner_id : Int32
  resource_owner_name : String
  paths : Array[String]
}

///|
fn Store::load_snapshot_effective_groups(
  self : Store,
  snapshot_id : String,
) -> Array[EffectiveGrantGroup] raise @plugin_kit.ApiFail {
  let groups : Array[EffectiveGrantGroup] = []
  let idx_map : Map[String, Int] = Map([])
  let stmt = prepare_stmt(
    self.conn,
    "SELECT sg.id, sg.effective_key, sg.grant_path, p.id, e.id, p.external_account_id, p.display_name, p.principal_type, p.host_user_id, p.owner_id, p.owner_name, p.employment_status, e.resource_key, e.permission_key, e.title, e.risk_level, e.resource_owner_id, e.resource_owner_name FROM snapshot_grants sg JOIN principals p ON p.id = sg.principal_id JOIN entitlements e ON e.id = sg.entitlement_id WHERE sg.snapshot_id = ? ORDER BY sg.source_key ASC",
  )
  bind_str(stmt, 1, snapshot_id)
  try {
    while stmt.step() {
      let eff_k = col_str(stmt, 1)
      let gpath = col_str(stmt, 2)
      match idx_map.get(eff_k) {
        Some(i) => {
          let arr = groups[i].paths
          if !arr.contains(gpath) {
            arr.push(gpath)
          }
        }
        None => {
          idx_map[eff_k] = groups.length()
          groups.push({
            primary_grant_id: col_str(stmt, 0),
            effective_key: eff_k,
            principal_id: col_str(stmt, 3),
            entitlement_id: col_str(stmt, 4),
            external_account_id: col_str(stmt, 5),
            display_name: col_str(stmt, 6),
            principal_type: col_str(stmt, 7),
            host_user_id: col_int(stmt, 8),
            owner_id: col_int(stmt, 9),
            owner_name: col_str(stmt, 10),
            employment_status: col_str(stmt, 11),
            resource_key: col_str(stmt, 12),
            permission_key: col_str(stmt, 13),
            entitlement_title: col_str(stmt, 14),
            risk_level: col_str(stmt, 15),
            resource_owner_id: col_int(stmt, 16),
            resource_owner_name: col_str(stmt, 17),
            paths: [gpath],
          })
        }
      }
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  groups
}

///|
/// AR-02: Determine if `reviewer_id` is forbidden from reviewing this principal (self-review,
/// including reviewing a service account controlled by oneself).
fn is_self_review(
  reviewer_id : Int32,
  principal_type : String,
  host_user_id : Int32,
  owner_id : Int32,
) -> Bool {
  if reviewer_id <= 0 {
    return false
  }
  if host_user_id > 0 && reviewer_id == host_user_id {
    return true
  }
  if principal_type == "service_account" && owner_id > 0 && reviewer_id == owner_id {
    return true
  }
  false
}

///|
pub fn Store::compute_campaign_rates(
  self : Store,
  campaign_id : String,
  frozen_grant_count : Int32,
) -> (Int32, Int32, Double, Int32, Int32, Double, Int32, Int32) raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*), SUM(CASE WHEN status = 'decided' THEN 1 ELSE 0 END), SUM(CASE WHEN status = 'conflict' THEN 1 ELSE 0 END), SUM(CASE WHEN routing_status IN ('needs_owner','self_review_blocked') AND status != 'decided' THEN 1 ELSE 0 END) FROM review_items WHERE campaign_id = ?",
  )
  bind_str(stmt, 1, campaign_id)
  let mut total_items = 0
  let mut decided_items = 0
  let mut conflict_items = 0
  let mut blocked_routing = 0
  try {
    if stmt.step() {
      total_items = col_int(stmt, 0)
      decided_items = col_int(stmt, 1)
      conflict_items = col_int(stmt, 2)
      blocked_routing = col_int(stmt, 3)
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)

  let rstmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*), SUM(CASE WHEN status = 'verified' THEN 1 ELSE 0 END) FROM revocation_tasks WHERE campaign_id = ?",
  )
  bind_str(rstmt, 1, campaign_id)
  let mut rev_total = 0
  let mut rev_verified = 0
  try {
    if rstmt.step() {
      rev_total = col_int(rstmt, 0)
      rev_verified = col_int(rstmt, 1)
    }
  } catch {
    e => {
      finish_stmt(rstmt)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(rstmt)

  let denom = if frozen_grant_count > 0 { frozen_grant_count } else { total_items }
  let cov_pct = calc_rate_pct(decided_items, denom)
  let rev_pct = if rev_total == 0 {
    100.0
  } else {
    calc_rate_pct(rev_verified, rev_total)
  }
  (
    denom,
    decided_items,
    cov_pct,
    rev_total,
    rev_verified,
    rev_pct,
    conflict_items,
    blocked_routing,
  )
}

///|
pub fn Store::list_campaigns(
  self : Store,
  actor : AuthUser,
  status_filter~ : String = "",
) -> Array[Json] raise @plugin_kit.ApiFail {
  let out : Array[Json] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT c.id, c.domain_id, c.code, c.title, c.period_label, c.system_id, s.code, s.name, c.baseline_snapshot_id, sn.external_key, c.two_stage, c.owner_id, c.owner_name, c.default_manager_id, c.default_manager_name, c.default_resource_owner_id, c.default_resource_owner_name, c.cutoff_at, c.due_at, c.status, c.frozen_grant_count, c.parent_campaign_id, c.is_supplemental, c.abort_reason, c.closed_at, c.created_at, c.updated_at, c.row_version FROM campaigns c JOIN review_systems s ON s.id = c.system_id JOIN snapshots sn ON sn.id = c.baseline_snapshot_id WHERE c.workspace_id = ? ORDER BY c.created_at DESC",
  )
  bind_str(stmt, 1, actor.workspace_id)
  let rows : Array[Map[String, Json]] = []
  try {
    while stmt.step() {
      let dom = col_str(stmt, 1)
      if !actor.can_access_domain(dom) {
        continue
      }
      let st = col_str(stmt, 19)
      if status_filter != "" && status_filter != "all" && st != status_filter {
        continue
      }
      let cid = col_str(stmt, 0)
      let frozen_cnt = col_int(stmt, 20)
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(cid)
      m["domainId"] = Json::string(dom)
      m["code"] = Json::string(col_str(stmt, 2))
      m["title"] = Json::string(col_str(stmt, 3))
      m["periodLabel"] = Json::string(col_str(stmt, 4))
      m["systemId"] = Json::string(col_str(stmt, 5))
      m["systemCode"] = Json::string(col_str(stmt, 6))
      m["systemName"] = Json::string(col_str(stmt, 7))
      m["baselineSnapshotId"] = Json::string(col_str(stmt, 8))
      m["baselineSnapshotKey"] = Json::string(col_str(stmt, 9))
      m["twoStage"] = Json::boolean(col_bool(stmt, 10))
      m["ownerId"] = Json::number(col_int(stmt, 11).to_double())
      m["ownerName"] = Json::string(col_str(stmt, 12))
      m["defaultManagerId"] = Json::number(col_int(stmt, 13).to_double())
      m["defaultManagerName"] = Json::string(col_str(stmt, 14))
      m["defaultResourceOwnerId"] = Json::number(col_int(stmt, 15).to_double())
      m["defaultResourceOwnerName"] = Json::string(col_str(stmt, 16))
      m["cutoffAt"] = Json::string(col_str(stmt, 17))
      m["dueAt"] = Json::string(col_str(stmt, 18))
      m["status"] = Json::string(st)
      m["frozenGrantCount"] = Json::number(frozen_cnt.to_double())
      m["parentCampaignId"] = Json::string(col_str(stmt, 21))
      m["isSupplemental"] = Json::boolean(col_bool(stmt, 22))
      m["abortReason"] = Json::string(col_str(stmt, 23))
      m["closedAt"] = Json::string(col_str(stmt, 24))
      m["createdAt"] = Json::string(col_str(stmt, 25))
      m["updatedAt"] = Json::string(col_str(stmt, 26))
      m["version"] = Json::number(col_int(stmt, 27).to_double())
      rows.push(m)
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)

  for m in rows {
    let cid = json_str(m, "id", "")
    let frozen_cnt = json_int(m, "frozenGrantCount", 0)
    let (
      denom,
      decided,
      cov_pct,
      rev_tot,
      rev_ver,
      rev_pct,
      conflicts,
      blocked_rt,
    ) = self.compute_campaign_rates(cid, frozen_cnt)
    m["reviewDenominator"] = Json::number(denom.to_double())
    m["decidedCount"] = Json::number(decided.to_double())
    m["reviewCoverageRate"] = Json::number(cov_pct)
    m["revocationTotal"] = Json::number(rev_tot.to_double())
    m["revocationVerified"] = Json::number(rev_ver.to_double())
    m["revocationCompletionRate"] = Json::number(rev_pct)
    m["conflictCount"] = Json::number(conflicts.to_double())
    m["routingExceptionCount"] = Json::number(blocked_rt.to_double())
    let st = json_str(m, "status", "")
    let actions : Array[String] = []
    if st == "draft" || st == "ready" {
      actions.push("preview")
      actions.push("start")
      actions.push("delete_draft")
    } else if st == "running" || st == "collecting_execution" || st == "verifying" {
      actions.push("execution_list")
      actions.push("drift_preview")
      actions.push("close")
      actions.push("abort")
    }
    m["allowedActions"] = Json::array(actions.map(Json::string))
    out.push(Json::object(m))
  }
  out
}

///|
pub fn Store::get_campaign(
  self : Store,
  actor : AuthUser,
  campaign_id : String,
) -> Json raise @plugin_kit.ApiFail {
  let all = self.list_campaigns(actor)
  for item in all {
    if item is Object(m) && json_str(m, "id", "") == campaign_id {
      let out = m
      // Attach supplemental campaigns count
      let sc = prepare_stmt(
        self.conn,
        "SELECT COUNT(*) FROM campaigns WHERE parent_campaign_id = ?",
      )
      bind_str(sc, 1, campaign_id)
      let mut sup_cnt = 0
      try {
        if sc.step() {
          sup_cnt = col_int(sc, 0)
        }
      } catch {
        _ => ()
      }
      finish_stmt(sc)
      out["supplementalCount"] = Json::number(sup_cnt.to_double())
      return Json::object(out)
    }
  }
  raise @plugin_kit.NotFound("复核活动不存在或无访问权限")
}

///|
pub fn Store::create_campaign_draft(
  self : Store,
  actor : AuthUser,
  body : Map[String, Json],
  req_id : String,
) -> Json raise @plugin_kit.ApiFail {
  if !(actor.is_admin || actor.is_campaign_owner) {
    raise @plugin_kit.Forbidden("仅系统管理员或复核活动负责人可创建复核活动草稿")
  }
  let code = json_str(body, "code", "").trim().to_owned()
  let title = json_str(body, "title", "").trim().to_owned()
  let system_id = json_str_opt(body, "systemId", "system_id", "")
    .trim()
    .to_owned()
  let snapshot_id = json_str_opt(
    body,
    "baselineSnapshotId",
    "baseline_snapshot_id",
    "",
  )
    .trim()
    .to_owned()
  let due_at = json_str_opt(body, "dueAt", "due_at", "").trim().to_owned()
  if code == "" || title == "" || system_id == "" || snapshot_id == "" {
    raise @plugin_kit.BadRequest(
      "CAMPAIGN_FIELDS_REQUIRED",
      "code、title、systemId 与 baselineSnapshotId 均为必填项",
    )
  }
  let dom = match self.get_system_domain(system_id) {
    Some(d) if actor.can_access_domain(d) => d
    _ => raise @plugin_kit.NotFound("受控系统不存在或无访问权限")
  }
  // Verify snapshot belongs to system
  let sq = prepare_stmt(
    self.conn,
    "SELECT system_id, captured_at FROM snapshots WHERE id = ? AND workspace_id = ?",
  )
  bind_str(sq, 1, snapshot_id)
  bind_str(sq, 2, actor.workspace_id)
  let mut snap_sys = ""
  let mut snap_cap = ""
  try {
    if sq.step() {
      snap_sys = col_str(sq, 0)
      snap_cap = col_str(sq, 1)
    }
  } catch {
    e => {
      finish_stmt(sq)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(sq)
  if snap_sys != system_id {
    raise @plugin_kit.BadRequest(
      "SNAPSHOT_SYSTEM_MISMATCH",
      "所选快照不属于该受控系统",
    )
  }

  let period = json_str_opt(body, "periodLabel", "period_label", "2027-Q1")
  let two_stage = json_bool_opt(body, "twoStage", "two_stage", true)
  let cutoff_at = json_str_opt(body, "cutoffAt", "cutoff_at", snap_cap)
  let due_resolved = if due_at == "" { "2027-03-31" } else { due_at }
  let def_mgr_id = json_int_opt(body, "defaultManagerId", "default_manager_id", 1002)
  let def_mgr_name = json_str_opt(
    body,
    "defaultManagerName",
    "default_manager_name",
    "周明",
  )
  let def_ro_id = json_int_opt(
    body,
    "defaultResourceOwnerId",
    "default_resource_owner_id",
    actor.userid,
  )
  let def_ro_name = json_str_opt(
    body,
    "defaultResourceOwnerName",
    "default_resource_owner_name",
    actor.nickname,
  )
  let scope_json = json_str_opt(body, "scopeJson", "scope_json", "{}")

  let id = self.next_id("cmp")
  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO campaigns(id, workspace_id, domain_id, code, title, period_label, system_id, baseline_snapshot_id, scope_json, two_stage, owner_id, owner_name, default_manager_id, default_manager_name, default_resource_owner_id, default_resource_owner_name, cutoff_at, due_at, status, frozen_grant_count, parent_campaign_id, is_supplemental, abort_reason, closed_at, created_at, updated_at, row_version) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', 0, '', 0, '', '', ?, ?, 1)",
    )
    bind_str(ins, 1, id)
    bind_str(ins, 2, actor.workspace_id)
    bind_str(ins, 3, dom)
    bind_str(ins, 4, code)
    bind_str(ins, 5, title)
    bind_str(ins, 6, period)
    bind_str(ins, 7, system_id)
    bind_str(ins, 8, snapshot_id)
    bind_str(ins, 9, scope_json)
    bind_bool(ins, 10, two_stage)
    bind_int(ins, 11, actor.userid)
    bind_str(ins, 12, actor.nickname)
    bind_int(ins, 13, def_mgr_id)
    bind_str(ins, 14, def_mgr_name)
    bind_int(ins, 15, def_ro_id)
    bind_str(ins, 16, def_ro_name)
    bind_str(ins, 17, cutoff_at)
    bind_str(ins, 18, due_resolved)
    bind_str(ins, 19, now)
    bind_str(ins, 20, now)
    try {
      while ins.step() {
        ()
      }
      finish_stmt(ins)
    } catch {
      e => {
        finish_stmt(ins)
        let msg = @debug.to_string(e)
        if msg.contains("UNIQUE") {
          raise @plugin_kit.Conflict("CAMPAIGN_CODE_EXISTS", "复核活动编号 \{code} 已存在")
        }
        raise @plugin_kit.Internal("创建复核活动失败: \{msg}")
      }
    }

    let cs = prepare_stmt(
      self.conn,
      "INSERT OR IGNORE INTO campaign_snapshots(campaign_id, snapshot_id, role, attached_at) VALUES(?, ?, 'baseline', ?)",
    )
    bind_str(cs, 1, id)
    bind_str(cs, 2, snapshot_id)
    bind_str(cs, 3, now)
    step_and_finalize(cs)

    self.append_audit(
      dom,
      "campaign",
      id,
      actor,
      "campaign.create_draft",
      "{}",
      "{\"code\":\"\{code}\",\"title\":\"\{title}\"}",
      "创建复核活动草稿 \{code}",
      req_id,
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.get_campaign(actor, id)
}

///|
/// AR-01 & AR-02: Preview campaign routing before start — calculates total items,
/// self-review conflicts (requiring substitute), missing-owner anomalies, and terminated/expiring accounts.
pub fn Store::preview_campaign(
  self : Store,
  actor : AuthUser,
  campaign_id : String,
  substitutes : Map[String, Json],
) -> Json raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT domain_id, baseline_snapshot_id, default_manager_id, default_manager_name, default_resource_owner_id, default_resource_owner_name, two_stage, status FROM campaigns WHERE id = ? AND workspace_id = ?",
  )
  bind_str(stmt, 1, campaign_id)
  bind_str(stmt, 2, actor.workspace_id)
  let mut dom = ""
  let mut snap_id = ""
  let mut def_mgr_id = 0
  let mut def_mgr_name = ""
  let mut def_ro_id = 0
  let mut def_ro_name = ""
  let mut two_stage = true
  let mut status = ""
  try {
    if stmt.step() {
      dom = col_str(stmt, 0)
      snap_id = col_str(stmt, 1)
      def_mgr_id = col_int(stmt, 2)
      def_mgr_name = col_str(stmt, 3)
      def_ro_id = col_int(stmt, 4)
      def_ro_name = col_str(stmt, 5)
      two_stage = col_bool(stmt, 6)
      status = col_str(stmt, 7)
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  if dom == "" || !actor.can_access_domain(dom) {
    raise @plugin_kit.NotFound("复核活动不存在或无访问权限")
  }
  let _ = (def_ro_id, def_ro_name, two_stage)

  let groups = self.load_snapshot_effective_groups(snap_id)
  let self_review_conflicts : Array[Json] = []
  let missing_owner_items : Array[Json] = []
  let anomalies : Array[Json] = []
  let mut high_risk_cnt = 0

  for g in groups {
    if is_high_risk(g.risk_level) {
      high_risk_cnt = high_risk_cnt + 1
    }
    let ownerless = (g.principal_type == "service_account" ||
      g.principal_type == "orphan") &&
      g.owner_id <= 0
    if ownerless {
      let m : Map[String, Json] = Map([])
      m["effectiveKey"] = Json::string(g.effective_key)
      m["externalAccountId"] = Json::string(g.external_account_id)
      m["displayName"] = Json::string(g.display_name)
      m["entitlementTitle"] = Json::string(g.entitlement_title)
      m["reason"] = Json::string("服务/孤儿账号缺少责任人，进入待认领异常队列")
      missing_owner_items.push(Json::object(m))
      anomalies.push(Json::object(m))
      continue
    }
    if g.employment_status == "terminated" {
      let a : Map[String, Json] = Map([])
      a["kind"] = Json::string("terminated_employee")
      a["externalAccountId"] = Json::string(g.external_account_id)
      a["displayName"] = Json::string(g.display_name)
      a["paths"] = Json::array(g.paths.map(Json::string))
      anomalies.push(Json::object(a))
    }

    let primary_reviewer = if g.owner_id > 0 &&
      g.principal_type != "service_account" {
      g.owner_id
    } else {
      def_mgr_id
    }
    let primary_name = if g.owner_id > 0 &&
      g.principal_type != "service_account" &&
      g.owner_name != "" {
      g.owner_name
    } else {
      def_mgr_name
    }

    // Check self-review (AR-02)
    if is_self_review(
      primary_reviewer,
      g.principal_type,
      g.host_user_id,
      g.owner_id,
    ) {
      let sub_id = json_int(substitutes, g.external_account_id, 0)
      let resolved = sub_id > 0 &&
        !is_self_review(sub_id, g.principal_type, g.host_user_id, g.owner_id)
      let c : Map[String, Json] = Map([])
      c["effectiveKey"] = Json::string(g.effective_key)
      c["externalAccountId"] = Json::string(g.external_account_id)
      c["displayName"] = Json::string(g.display_name)
      c["entitlementTitle"] = Json::string(g.entitlement_title)
      c["blockedReviewerId"] = Json::number(primary_reviewer.to_double())
      c["blockedReviewerName"] = Json::string(primary_name)
      c["substituteReviewerId"] = Json::number(sub_id.to_double())
      c["resolved"] = Json::boolean(resolved)
      self_review_conflicts.push(Json::object(c))
    }
  }

  let res : Map[String, Json] = Map([])
  res["campaignId"] = Json::string(campaign_id)
  res["status"] = Json::string(status)
  res["estimatedReviewItems"] = Json::number(groups.length().to_double())
  res["highRiskCount"] = Json::number(high_risk_cnt.to_double())
  res["selfReviewConflicts"] = Json::array(self_review_conflicts)
  res["missingOwnerItems"] = Json::array(missing_owner_items)
  res["anomalies"] = Json::array(anomalies)
  Json::object(res)
}

///|
/// Start campaign: freeze snapshot grants into review_items (one per effective permission, preserving all grant paths!).
/// Enforces AR-01 (ownerless -> needs_owner) and AR-02 (self-review -> self_review_blocked unless valid substitute provided).
pub fn Store::start_campaign(
  self : Store,
  actor : AuthUser,
  campaign_id : String,
  body : Map[String, Json],
  req_id : String,
) -> Json raise @plugin_kit.ApiFail {
  if !(actor.is_admin || actor.is_campaign_owner) {
    raise @plugin_kit.Forbidden("仅系统管理员或复核活动负责人可启动复核活动")
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT domain_id, baseline_snapshot_id, default_manager_id, default_manager_name, default_resource_owner_id, default_resource_owner_name, two_stage, status, row_version FROM campaigns WHERE id = ? AND workspace_id = ?",
  )
  bind_str(stmt, 1, campaign_id)
  bind_str(stmt, 2, actor.workspace_id)
  let mut dom = ""
  let mut snap_id = ""
  let mut def_mgr_id = 0
  let mut def_mgr_name = ""
  let mut def_ro_id = 0
  let mut def_ro_name = ""
  let mut two_stage = true
  let mut status = ""
  let mut cur_ver = 0
  try {
    if stmt.step() {
      dom = col_str(stmt, 0)
      snap_id = col_str(stmt, 1)
      def_mgr_id = col_int(stmt, 2)
      def_mgr_name = col_str(stmt, 3)
      def_ro_id = col_int(stmt, 4)
      def_ro_name = col_str(stmt, 5)
      two_stage = col_bool(stmt, 6)
      status = col_str(stmt, 7)
      cur_ver = col_int(stmt, 8)
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  if dom == "" || !actor.can_access_domain(dom) {
    raise @plugin_kit.NotFound("复核活动不存在或无访问权限")
  }
  if status != "draft" && status != "ready" {
    raise @plugin_kit.Conflict(
      "CAMPAIGN_ALREADY_STARTED",
      "当前活动状态为 \{status}，不可重复启动",
    )
  }
  let exp_ver = json_int_opt(body, "expectedVersion", "expected_version", 0)
  if exp_ver > 0 && exp_ver != cur_ver {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "活动版本已变更，请刷新后重试")
  }

  let sub_map : Map[String, Json] = match body.get("substitutes") {
    Some(Object(m)) => m
    _ => Map([])
  }
  let sub_names : Map[String, Json] = match body.get("substituteNames") {
    Some(Object(m)) => m
    _ => Map([])
  }

  let groups = self.load_snapshot_effective_groups(snap_id)
  if groups.length() == 0 {
    raise @plugin_kit.BadRequest("EMPTY_SNAPSHOT", "基准快照不含任何待复核权限")
  }

  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    for g in groups {
      let ri_id = self.next_id("ri")
      let high = is_high_risk(g.risk_level)
      let ownerless = (g.principal_type == "service_account" ||
        g.principal_type == "orphan") &&
        g.owner_id <= 0

      let mut reviewer_id = 0
      let mut reviewer_name = ""
      let mut sub_id = 0
      let mut sub_name = ""
      let mut routing_st = "ready"

      if ownerless {
        routing_st = "needs_owner"
      } else {
        reviewer_id = if g.owner_id > 0 && g.principal_type != "service_account" {
          g.owner_id
        } else if def_mgr_id > 0 {
          def_mgr_id
        } else {
          def_ro_id
        }
        reviewer_name = if g.owner_id > 0 &&
          g.principal_type != "service_account" &&
          g.owner_name != "" {
          g.owner_name
        } else if def_mgr_name != "" {
          def_mgr_name
        } else {
          def_ro_name
        }

        // Check self-review (AR-02)
        if is_self_review(
          reviewer_id,
          g.principal_type,
          g.host_user_id,
          g.owner_id,
        ) {
          let candidate_sub = json_int(sub_map, g.external_account_id, 0)
          if candidate_sub > 0 &&
            !is_self_review(
              candidate_sub,
              g.principal_type,
              g.host_user_id,
              g.owner_id,
            ) {
            sub_id = candidate_sub
            sub_name = json_str(
              sub_names,
              g.external_account_id,
              "替补复核人#\{candidate_sub}",
            )
            routing_st = "ready"
          } else {
            // AR-02: Without substitute, CANNOT enter decidable state!
            routing_st = "self_review_blocked"
          }
        }
      }

      let stage = if two_stage && high { "manager" } else { "manager" }
      let ins = prepare_stmt(
        self.conn,
        "INSERT INTO review_items(id, workspace_id, domain_id, campaign_id, grant_id, effective_key, grant_paths_json, principal_id, entitlement_id, stage, reviewer_id, reviewer_name, substitute_reviewer_id, substitute_reviewer_name, routing_status, status, final_decision, target_permission, valid_until, exception_status, exception_supplement_created, stage1_decision, stage1_decider_id, stage1_decider_name, stage1_reason, stage2_decision, stage2_decider_id, stage2_decider_name, stage2_reason, is_high_risk, created_at, updated_at, row_version) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', '', '', '', '', 0, '', 0, '', '', '', 0, '', '', ?, ?, ?, 1)",
      )
      bind_str(ins, 1, ri_id)
      bind_str(ins, 2, actor.workspace_id)
      bind_str(ins, 3, dom)
      bind_str(ins, 4, campaign_id)
      bind_str(ins, 5, g.primary_grant_id)
      bind_str(ins, 6, g.effective_key)
      bind_str(ins, 7, str_array_to_json_str(g.paths))
      bind_str(ins, 8, g.principal_id)
      bind_str(ins, 9, g.entitlement_id)
      bind_str(ins, 10, stage)
      bind_int(ins, 11, reviewer_id)
      bind_str(ins, 12, reviewer_name)
      bind_int(ins, 13, sub_id)
      bind_str(ins, 14, sub_name)
      bind_str(ins, 15, routing_st)
      bind_bool(ins, 16, high)
      bind_str(ins, 17, now)
      bind_str(ins, 18, now)
      step_and_finalize(ins)
    }

    let upd = prepare_stmt(
      self.conn,
      "UPDATE campaigns SET status = 'running', frozen_grant_count = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
    )
    bind_int(upd, 1, groups.length())
    bind_str(upd, 2, now)
    bind_str(upd, 3, campaign_id)
    bind_int(upd, 4, cur_ver)
    step_and_finalize(upd)

    self.append_audit(
      dom,
      "campaign",
      campaign_id,
      actor,
      "campaign.start",
      "{\"status\":\"\{status}\"}",
      "{\"status\":\"running\",\"frozenGrantCount\":\{groups.length()}}",
      "启动权限复核活动并冻结基准快照",
      req_id,
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.get_campaign(actor, campaign_id)
}

///|
pub fn Store::list_review_items(
  self : Store,
  actor : AuthUser,
  campaign_id~ : String = "",
  status_filter~ : String = "",
  mine_only~ : Bool = false,
  conflict_only~ : Bool = false,
) -> Array[Json] raise @plugin_kit.ApiFail {
  let out : Array[Json] = []
  let mask_pii = actor.is_auditor && !actor.is_admin && !actor.is_campaign_owner
  let sql = if campaign_id != "" {
    "SELECT ri.id, ri.domain_id, ri.campaign_id, c.code, c.title, c.two_stage, ri.grant_id, ri.effective_key, ri.grant_paths_json, ri.principal_id, p.external_account_id, p.display_name, p.principal_type, p.host_user_id, p.owner_id, p.owner_name, p.department, p.employment_status, p.account_expires_at, ri.entitlement_id, e.resource_key, e.permission_key, e.title, e.risk_level, s.code, ri.stage, ri.reviewer_id, ri.reviewer_name, ri.substitute_reviewer_id, ri.substitute_reviewer_name, ri.routing_status, ri.status, ri.final_decision, ri.target_permission, ri.valid_until, ri.exception_status, ri.stage1_decision, ri.stage1_decider_name, ri.stage1_reason, ri.stage2_decision, ri.stage2_decider_name, ri.stage2_reason, ri.is_high_risk, ri.updated_at, ri.row_version FROM review_items ri JOIN campaigns c ON c.id = ri.campaign_id JOIN principals p ON p.id = ri.principal_id JOIN entitlements e ON e.id = ri.entitlement_id JOIN review_systems s ON s.id = c.system_id WHERE ri.workspace_id = ? AND ri.campaign_id = ? ORDER BY ri.status ASC, ri.is_high_risk DESC, p.external_account_id ASC"
  } else {
    "SELECT ri.id, ri.domain_id, ri.campaign_id, c.code, c.title, c.two_stage, ri.grant_id, ri.effective_key, ri.grant_paths_json, ri.principal_id, p.external_account_id, p.display_name, p.principal_type, p.host_user_id, p.owner_id, p.owner_name, p.department, p.employment_status, p.account_expires_at, ri.entitlement_id, e.resource_key, e.permission_key, e.title, e.risk_level, s.code, ri.stage, ri.reviewer_id, ri.reviewer_name, ri.substitute_reviewer_id, ri.substitute_reviewer_name, ri.routing_status, ri.status, ri.final_decision, ri.target_permission, ri.valid_until, ri.exception_status, ri.stage1_decision, ri.stage1_decider_name, ri.stage1_reason, ri.stage2_decision, ri.stage2_decider_name, ri.stage2_reason, ri.is_high_risk, ri.updated_at, ri.row_version FROM review_items ri JOIN campaigns c ON c.id = ri.campaign_id JOIN principals p ON p.id = ri.principal_id JOIN entitlements e ON e.id = ri.entitlement_id JOIN review_systems s ON s.id = c.system_id WHERE ri.workspace_id = ? ORDER BY ri.status ASC, ri.is_high_risk DESC, p.external_account_id ASC"
  }
  let stmt = prepare_stmt(self.conn, sql)
  bind_str(stmt, 1, actor.workspace_id)
  if campaign_id != "" {
    bind_str(stmt, 2, campaign_id)
  }
  try {
    while stmt.step() {
      let dom = col_str(stmt, 1)
      if !actor.can_access_domain(dom) {
        continue
      }
      let st = col_str(stmt, 31)
      if status_filter != "" && status_filter != "all" && st != status_filter {
        continue
      }
      if conflict_only && st != "conflict" {
        continue
      }
      let rev_id = col_int(stmt, 26)
      let sub_id = col_int(stmt, 28)
      if mine_only &&
        !actor.is_admin &&
        !actor.is_campaign_owner &&
        rev_id != actor.userid &&
        sub_id != actor.userid {
        continue
      }
      let raw_acc = col_str(stmt, 10)
      let raw_disp = col_str(stmt, 11)
      let ptype = col_str(stmt, 12)
      let host_uid = col_int(stmt, 13)
      let owner_id = col_int(stmt, 14)
      let r_st = col_str(stmt, 30)
      let self_blocked = is_self_review(actor.userid, ptype, host_uid, owner_id)

      let actions : Array[String] = []
      if !actor.is_auditor {
        if st == "conflict" && (actor.is_admin || actor.is_campaign_owner) && !self_blocked {
          actions.push("resolve_conflict")
        }
        if (st == "pending" || st == "reopened") && r_st == "ready" && !self_blocked {
          actions.push("decide")
        }
        if (st == "pending" || st == "reopened") &&
          (actor.is_admin || actor.is_campaign_owner || actor.is_manager) {
          actions.push("delegate")
        }
        if st == "decided" && (actor.is_admin || actor.is_campaign_owner) {
          actions.push("reopen")
        }
      }

      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(stmt, 0))
      m["domainId"] = Json::string(dom)
      m["campaignId"] = Json::string(col_str(stmt, 2))
      m["campaignCode"] = Json::string(col_str(stmt, 3))
      m["campaignTitle"] = Json::string(col_str(stmt, 4))
      m["twoStage"] = Json::boolean(col_bool(stmt, 5))
      m["grantId"] = Json::string(col_str(stmt, 6))
      m["effectiveKey"] = Json::string(col_str(stmt, 7))
      m["grantPaths"] = Json::array(
        parse_json_str_array(col_str(stmt, 8)).map(Json::string),
      )
      m["principalId"] = Json::string(col_str(stmt, 9))
      m["externalAccountId"] = Json::string(
        if mask_pii { mask_account_id(raw_acc) } else { raw_acc },
      )
      m["displayName"] = Json::string(
        if mask_pii { mask_account_id(raw_disp) } else { raw_disp },
      )
      m["principalType"] = Json::string(ptype)
      m["hostUserId"] = Json::number(host_uid.to_double())
      m["ownerId"] = Json::number(owner_id.to_double())
      m["ownerName"] = Json::string(col_str(stmt, 15))
      m["department"] = Json::string(col_str(stmt, 16))
      m["employmentStatus"] = Json::string(col_str(stmt, 17))
      m["accountExpiresAt"] = Json::string(col_str(stmt, 18))
      m["entitlementId"] = Json::string(col_str(stmt, 19))
      m["resourceKey"] = Json::string(col_str(stmt, 20))
      m["permissionKey"] = Json::string(col_str(stmt, 21))
      m["entitlementTitle"] = Json::string(col_str(stmt, 22))
      m["riskLevel"] = Json::string(col_str(stmt, 23))
      m["systemCode"] = Json::string(col_str(stmt, 24))
      m["stage"] = Json::string(col_str(stmt, 25))
      m["reviewerId"] = Json::number(rev_id.to_double())
      m["reviewerName"] = Json::string(col_str(stmt, 27))
      m["substituteReviewerId"] = Json::number(sub_id.to_double())
      m["substituteReviewerName"] = Json::string(col_str(stmt, 29))
      m["routingStatus"] = Json::string(r_st)
      m["status"] = Json::string(st)
      m["finalDecision"] = Json::string(col_str(stmt, 32))
      m["targetPermission"] = Json::string(col_str(stmt, 33))
      m["validUntil"] = Json::string(col_str(stmt, 34))
      m["exceptionStatus"] = Json::string(col_str(stmt, 35))
      m["stage1Decision"] = Json::string(col_str(stmt, 36))
      m["stage1DeciderName"] = Json::string(col_str(stmt, 37))
      m["stage1Reason"] = Json::string(col_str(stmt, 38))
      m["stage2Decision"] = Json::string(col_str(stmt, 39))
      m["stage2DeciderName"] = Json::string(col_str(stmt, 40))
      m["stage2Reason"] = Json::string(col_str(stmt, 41))
      m["isHighRisk"] = Json::boolean(col_bool(stmt, 42))
      m["updatedAt"] = Json::string(col_str(stmt, 43))
      m["version"] = Json::number(col_int(stmt, 44).to_double())
      m["selfReviewBlockedForActor"] = Json::boolean(self_blocked)
      m["allowedActions"] = Json::array(actions.map(Json::string))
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
pub fn Store::preview_review_decision(
  self : Store,
  actor : AuthUser,
  item_id : String,
  body : Map[String, Json],
) -> Json raise @plugin_kit.ApiFail {
  let decision = json_str(body, "decision", "").trim().to_owned()
  if !is_valid_decision(decision) {
    raise @plugin_kit.BadRequest(
      "INVALID_DECISION",
      "决策仅支持 retain / revoke / downgrade / exception",
    )
  }
  let items = self.list_review_items(actor)
  for it in items {
    if it is Object(m) && json_str(m, "id", "") == item_id {
      let risk = json_str(m, "riskLevel", "low")
      let two_stage = json_bool(m, "twoStage", true)
      let st1 = json_str(m, "stage1Decision", "")
      let r_st = json_str(m, "routingStatus", "ready")
      let self_blocked = json_bool(m, "selfReviewBlockedForActor", false)
      let paths = json_str_array(m, "grantPaths")

      let warnings : Array[String] = []
      if self_blocked {
        warnings.push("严禁自审：当前登录人不能复核本人或本人控制的服务账号权限")
      }
      if r_st == "self_review_blocked" {
        warnings.push("尚未指定替补复核人，当前项目不可提交决定")
      }
      if r_st == "needs_owner" {
        warnings.push("无主服务账号尚未认领责任人，不可直接提交决定")
      }
      if is_high_risk(risk) && decision == "retain" {
        warnings.push("高敏权限禁止批量保留，须逐项核验业务用途并经资源负责人复核")
      }
      if two_stage && st1 != "" && st1 != decision {
        warnings.push(
          "第二阶段决定（\{decision}）与第一阶段经理决定（\{st1}）存在矛盾，提交后将进入冲突队列等待独立裁定，暂不生成回收任务",
        )
      }
      if (decision == "revoke" || decision == "downgrade") && paths.length() > 1 {
        warnings.push(
          "该权限存在 \{paths.length()} 条继承路径（\{paths.join("、")}），IT 须全部移除并经完整新快照复验",
        )
      }

      let res : Map[String, Json] = Map([])
      res["itemId"] = Json::string(item_id)
      res["proposedDecision"] = Json::string(decision)
      res["willTriggerRevocation"] = Json::boolean(
        (decision == "revoke" || decision == "downgrade") &&
        !(two_stage && st1 != "" && st1 != decision),
      )
      res["willEnterConflictQueue"] = Json::boolean(
        two_stage && st1 != "" && st1 != decision,
      )
      res["affectedPaths"] = Json::array(paths.map(Json::string))
      res["canSubmit"] = Json::boolean(!self_blocked && r_st == "ready")
      res["warnings"] = Json::array(warnings.map(Json::string))
      return Json::object(res)
    }
  }
  raise @plugin_kit.NotFound("复核项不存在或无访问权限")
}

///|
/// Helper: create revocation task inside active transaction when final decision is revoke/downgrade.
fn Store::ensure_revocation_task_tx(
  self : Store,
  workspace_id : String,
  domain_id : String,
  campaign_id : String,
  item_id : String,
  decision_id : String,
  principal_id : String,
  entitlement_id : String,
  effective_key : String,
  action_type : String,
  target_permission : String,
  required_paths_json : String,
  now : String,
) -> String raise @plugin_kit.ApiFail {
  let q = prepare_stmt(
    self.conn,
    "SELECT id FROM revocation_tasks WHERE campaign_id = ? AND item_id = ?",
  )
  bind_str(q, 1, campaign_id)
  bind_str(q, 2, item_id)
  let mut existing = ""
  try {
    if q.step() {
      existing = col_str(q, 0)
    }
  } catch {
    e => {
      finish_stmt(q)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(q)
  if existing != "" {
    let upd = prepare_stmt(
      self.conn,
      "UPDATE revocation_tasks SET decision_id = ?, action_type = ?, target_permission = ?, required_paths_json = ?, status = 'pending', updated_at = ?, row_version = row_version + 1 WHERE id = ?",
    )
    bind_str(upd, 1, decision_id)
    bind_str(upd, 2, action_type)
    bind_str(upd, 3, target_permission)
    bind_str(upd, 4, required_paths_json)
    bind_str(upd, 5, now)
    bind_str(upd, 6, existing)
    step_and_finalize(upd)
    return existing
  }
  let task_id = self.next_id("rev")
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO revocation_tasks(id, workspace_id, domain_id, campaign_id, item_id, decision_id, principal_id, entitlement_id, effective_key, action_type, target_permission, required_paths_json, removed_paths_json, executor_id, executor_name, external_ticket, execution_list_id, status, latest_verification_result, created_at, updated_at, row_version) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', 0, '', '', '', 'pending', '', ?, ?, 1)",
  )
  bind_str(ins, 1, task_id)
  bind_str(ins, 2, workspace_id)
  bind_str(ins, 3, domain_id)
  bind_str(ins, 4, campaign_id)
  bind_str(ins, 5, item_id)
  bind_str(ins, 6, decision_id)
  bind_str(ins, 7, principal_id)
  bind_str(ins, 8, entitlement_id)
  bind_str(ins, 9, effective_key)
  bind_str(ins, 10, action_type)
  bind_str(ins, 11, target_permission)
  bind_str(ins, 12, required_paths_json)
  bind_str(ins, 13, now)
  bind_str(ins, 14, now)
  step_and_finalize(ins)
  task_id
}

///|
/// Decide a single review item.
/// Enforces AR-02 (no self-review, must have substitute if self-review),
/// AR-03 (two-stage contradiction enters conflict queue & does NOT create revocation task until resolved),
/// exception requires valid_until, downgrade requires target_permission, reason required.
pub fn Store::decide_review_item(
  self : Store,
  actor : AuthUser,
  item_id : String,
  body : Map[String, Json],
  req_id : String,
) -> Json raise @plugin_kit.ApiFail {
  if actor.is_auditor && !actor.is_admin && !actor.is_manager && !actor.is_resource_owner && !actor.is_campaign_owner {
    raise @plugin_kit.Forbidden("审计观察员无权提交权限复核决定")
  }
  let decision = json_str(body, "decision", "").trim().to_owned()
  let reason = json_str(body, "reason", "").trim().to_owned()
  let target_perm = json_str_opt(body, "targetPermission", "target_permission", "")
    .trim()
    .to_owned()
  let valid_until = json_str_opt(body, "validUntil", "valid_until", "")
    .trim()
    .to_owned()
  let stage_input = json_str(body, "stage", "").trim().to_owned()
  let exp_ver = json_int_opt(body, "expectedVersion", "expected_version", 0)

  if !is_valid_decision(decision) {
    raise @plugin_kit.BadRequest(
      "INVALID_DECISION",
      "决策仅支持 retain / revoke / downgrade / exception",
    )
  }
  if reason == "" {
    raise @plugin_kit.BadRequest("REASON_REQUIRED", "复核决策必须填写业务用途或理由")
  }
  if decision == "exception" && valid_until == "" {
    raise @plugin_kit.BadRequest(
      "EXCEPTION_VALID_UNTIL_REQUIRED",
      "限期例外决定必须明确到期日期 validUntil",
    )
  }
  if decision == "downgrade" && target_perm == "" {
    raise @plugin_kit.BadRequest(
      "TARGET_PERMISSION_REQUIRED",
      "降权决定必须填写目标权限 targetPermission",
    )
  }

  let q = prepare_stmt(
    self.conn,
    "SELECT ri.domain_id, ri.campaign_id, c.status, c.two_stage, ri.principal_id, ri.entitlement_id, ri.effective_key, ri.grant_paths_json, ri.routing_status, ri.status, ri.stage1_decision, ri.stage1_decider_id, ri.stage2_decision, ri.is_high_risk, ri.row_version, p.principal_type, p.host_user_id, p.owner_id, ri.reviewer_id, ri.substitute_reviewer_id FROM review_items ri JOIN campaigns c ON c.id = ri.campaign_id JOIN principals p ON p.id = ri.principal_id WHERE ri.id = ? AND ri.workspace_id = ?",
  )
  bind_str(q, 1, item_id)
  bind_str(q, 2, actor.workspace_id)
  let mut dom = ""
  let mut camp_id = ""
  let mut camp_status = ""
  let mut two_stage = true
  let mut principal_id = ""
  let mut entitlement_id = ""
  let mut eff_key = ""
  let mut paths_json = "[]"
  let mut routing_st = ""
  let mut item_st = ""
  let mut st1_dec = ""
  let mut st1_actor = 0
  let mut st2_dec = ""
  let mut is_high = false
  let mut cur_ver = 0
  let mut ptype = ""
  let mut host_uid = 0
  let mut owner_id = 0
  let mut rev_id = 0
  let mut sub_id = 0
  try {
    if q.step() {
      dom = col_str(q, 0)
      camp_id = col_str(q, 1)
      camp_status = col_str(q, 2)
      two_stage = col_bool(q, 3)
      principal_id = col_str(q, 4)
      entitlement_id = col_str(q, 5)
      eff_key = col_str(q, 6)
      paths_json = col_str(q, 7)
      routing_st = col_str(q, 8)
      item_st = col_str(q, 9)
      st1_dec = col_str(q, 10)
      st1_actor = col_int(q, 11)
      st2_dec = col_str(q, 12)
      is_high = col_bool(q, 13)
      cur_ver = col_int(q, 14)
      ptype = col_str(q, 15)
      host_uid = col_int(q, 16)
      owner_id = col_int(q, 17)
      rev_id = col_int(q, 18)
      sub_id = col_int(q, 19)
    }
  } catch {
    e => {
      finish_stmt(q)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(q)

  if dom == "" || !actor.can_access_domain(dom) {
    raise @plugin_kit.NotFound("复核项不存在或无访问权限")
  }
  if camp_status == "closed" || camp_status == "aborted" || camp_status == "cancelled" {
    raise @plugin_kit.Conflict("CAMPAIGN_FROZEN", "活动已结束（\{camp_status}），不可修改复核决定")
  }
  if exp_ver > 0 && exp_ver != cur_ver {
    raise @plugin_kit.Conflict("VERSION_CONFLICT", "复核项版本冲突，请刷新后重试")
  }
  if item_st == "conflict" {
    raise @plugin_kit.Conflict(
      "ITEM_IN_CONFLICT_QUEUE",
      "该复核项处于阶段冲突队列中，须由独立负责人调用冲突裁定接口解决",
    )
  }

  // AR-02: Strict self-review prohibition!
  if is_self_review(actor.userid, ptype, host_uid, owner_id) {
    raise @plugin_kit.Forbidden(
      "严禁自审：不能复核本人或本人实际控制的服务账号权限",
    )
  }
  // AR-02: If routing_status is self_review_blocked (no substitute chosen), block!
  if routing_st == "self_review_blocked" {
    raise @plugin_kit.BadRequest(
      "SELF_REVIEW_SUBSTITUTE_REQUIRED",
      "该项目存在自审冲突且尚未选定替补复核人，不能进入可决定状态",
    )
  }
  // AR-01: If ownerless service account still needs_owner, block!
  if routing_st == "needs_owner" {
    raise @plugin_kit.BadRequest(
      "OWNER_REQUIRED_BEFORE_DECISION",
      "该无主服务账号尚在待认领异常队列，请先认领责任人或指定有效替补复核人",
    )
  }

  let _ = (st2_dec, rev_id, sub_id)

  // Determine stage: manager (stage 1) vs resource_owner (stage 2)
  let stage = if stage_input == "resource_owner" ||
    (two_stage && is_high && st1_dec != "") {
    "resource_owner"
  } else {
    "manager"
  }

  // Compute next revision_no
  let rcnt_stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(revision_no), 0) FROM decisions WHERE item_id = ?",
  )
  bind_str(rcnt_stmt, 1, item_id)
  let mut max_rev = 0
  try {
    if rcnt_stmt.step() {
      max_rev = col_int(rcnt_stmt, 0)
    }
  } catch {
    _ => ()
  }
  finish_stmt(rcnt_stmt)
  let next_rev = max_rev + 1
  let dec_id = self.next_id("dec")
  let now = @plugin_kit.now_iso()

  // Two-stage evaluation logic (AR-03)
  let mut next_status = "decided"
  let mut next_final = decision
  let mut next_stage = stage
  let mut next_exc_st = if decision == "exception" { "approved" } else { "" }
  let mut new_st1 = st1_dec
  let mut new_st1_id = st1_actor
  let mut new_st2 = ""
  let mut new_st2_id = 0
  let mut should_create_revocation = false

  if two_stage && is_high {
    if stage == "manager" && st1_dec == "" {
      new_st1 = decision
      new_st1_id = actor.userid
      // Wait for stage 2 resource_owner confirmation on high-risk two-stage items!
      next_status = "pending"
      next_final = ""
      next_stage = "resource_owner"
      next_exc_st = ""
    } else {
      // Stage 2 (resource_owner)
      new_st2 = decision
      new_st2_id = actor.userid
      if st1_dec != "" && st1_dec != decision {
        // AR-03: Stage contradiction -> conflict queue, DO NOT generate revocation task!
        next_status = "conflict"
        next_final = ""
        next_stage = "conflict_resolution"
        next_exc_st = ""
        should_create_revocation = false
      } else {
        next_status = "decided"
        next_final = decision
        next_stage = "resource_owner"
        next_exc_st = if decision == "exception" { "approved" } else { "" }
        should_create_revocation = decision == "revoke" || decision == "downgrade"
      }
    }
  } else {
    new_st1 = decision
    new_st1_id = actor.userid
    next_status = "decided"
    next_final = decision
    next_exc_st = if decision == "exception" { "approved" } else { "" }
    should_create_revocation = decision == "revoke" || decision == "downgrade"
  }

  let mut created_task_id = ""
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ins_d = prepare_stmt(
      self.conn,
      "INSERT INTO decisions(id, workspace_id, domain_id, item_id, revision_no, stage, decision, target_permission, reason, decider_id, decider_name, valid_until, is_active, invalidated_reason, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, '', ?)",
    )
    bind_str(ins_d, 1, dec_id)
    bind_str(ins_d, 2, actor.workspace_id)
    bind_str(ins_d, 3, dom)
    bind_str(ins_d, 4, item_id)
    bind_int(ins_d, 5, next_rev)
    bind_str(ins_d, 6, stage)
    bind_str(ins_d, 7, decision)
    bind_str(ins_d, 8, target_perm)
    bind_str(ins_d, 9, reason)
    bind_int(ins_d, 10, actor.userid)
    bind_str(ins_d, 11, actor.nickname)
    bind_str(ins_d, 12, valid_until)
    bind_str(ins_d, 13, now)
    step_and_finalize(ins_d)

    let upd = prepare_stmt(
      self.conn,
      "UPDATE review_items SET stage = ?, status = ?, final_decision = ?, target_permission = ?, valid_until = ?, exception_status = ?, stage1_decision = CASE WHEN ? = 'manager' THEN ? ELSE stage1_decision END, stage1_decider_id = CASE WHEN ? = 'manager' THEN ? ELSE stage1_decider_id END, stage1_decider_name = CASE WHEN ? = 'manager' THEN ? ELSE stage1_decider_name END, stage1_reason = CASE WHEN ? = 'manager' THEN ? ELSE stage1_reason END, stage2_decision = CASE WHEN ? = 'resource_owner' THEN ? ELSE stage2_decision END, stage2_decider_id = CASE WHEN ? = 'resource_owner' THEN ? ELSE stage2_decider_id END, stage2_decider_name = CASE WHEN ? = 'resource_owner' THEN ? ELSE stage2_decider_name END, stage2_reason = CASE WHEN ? = 'resource_owner' THEN ? ELSE stage2_reason END, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
    )
    bind_str(upd, 1, next_stage)
    bind_str(upd, 2, next_status)
    bind_str(upd, 3, next_final)
    bind_str(upd, 4, target_perm)
    bind_str(upd, 5, valid_until)
    bind_str(upd, 6, next_exc_st)
    bind_str(upd, 7, stage)
    bind_str(upd, 8, new_st1)
    bind_str(upd, 9, stage)
    bind_int(upd, 10, new_st1_id)
    bind_str(upd, 11, stage)
    bind_str(upd, 12, actor.nickname)
    bind_str(upd, 13, stage)
    bind_str(upd, 14, reason)
    bind_str(upd, 15, stage)
    bind_str(upd, 16, new_st2)
    bind_str(upd, 17, stage)
    bind_int(upd, 18, new_st2_id)
    bind_str(upd, 19, stage)
    bind_str(upd, 20, actor.nickname)
    bind_str(upd, 21, stage)
    bind_str(upd, 22, reason)
    bind_str(upd, 23, now)
    bind_str(upd, 24, item_id)
    bind_int(upd, 25, cur_ver)
    step_and_finalize(upd)

    if should_create_revocation {
      created_task_id = self.ensure_revocation_task_tx(
        actor.workspace_id,
        dom,
        camp_id,
        item_id,
        dec_id,
        principal_id,
        entitlement_id,
        eff_key,
        decision,
        target_perm,
        paths_json,
        now,
      )
    }

    self.append_audit(
      dom,
      "review_item",
      item_id,
      actor,
      "review_item.decide",
      "{\"status\":\"\{item_st}\"}",
      "{\"stage\":\"\{stage}\",\"decision\":\"\{decision}\",\"nextStatus\":\"\{next_status}\",\"revocationTaskId\":\"\{created_task_id}\"}",
      reason,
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
  res["itemId"] = Json::string(item_id)
  res["decisionId"] = Json::string(dec_id)
  res["stage"] = Json::string(stage)
  res["status"] = Json::string(next_status)
  res["finalDecision"] = Json::string(next_final)
  res["revocationTaskId"] = Json::string(created_task_id)
  res["version"] = Json::number((cur_ver + 1).to_double())
  Json::object(res)
}

///|
/// AR-03: Batch decide low-risk items. STRICTLY forbids batch retaining high-risk (`high`/`critical`) items!
pub fn Store::batch_decide_review_items(
  self : Store,
  actor : AuthUser,
  body : Map[String, Json],
  req_id : String,
) -> Json raise @plugin_kit.ApiFail {
  let item_ids = json_str_array(body, "itemIds")
  if item_ids.length() == 0 {
    raise @plugin_kit.BadRequest("ITEM_IDS_REQUIRED", "请至少选择一条待复核项")
  }
  let decision = json_str(body, "decision", "").trim().to_owned()
  let reason = json_str(body, "reason", "").trim().to_owned()
  if !is_valid_decision(decision) {
    raise @plugin_kit.BadRequest("INVALID_DECISION", "无效决策类型")
  }
  if reason == "" {
    raise @plugin_kit.BadRequest("REASON_REQUIRED", "批量复核必须填写理由")
  }

  let succeeded : Array[Json] = []
  let failed : Array[Json] = []
  let mut high_risk_retain_blocked = 0

  for iid in item_ids {
    // Check risk level first for AR-03
    let q = prepare_stmt(
      self.conn,
      "SELECT is_high_risk, domain_id FROM review_items WHERE id = ? AND workspace_id = ?",
    )
    bind_str(q, 1, iid)
    bind_str(q, 2, actor.workspace_id)
    let mut high = false
    let mut dom = ""
    try {
      if q.step() {
        high = col_bool(q, 0)
        dom = col_str(q, 1)
      }
    } catch {
      _ => ()
    }
    finish_stmt(q)

    if dom == "" || !actor.can_access_domain(dom) {
      let f : Map[String, Json] = Map([])
      f["itemId"] = Json::string(iid)
      f["code"] = Json::string("NOT_FOUND")
      f["message"] = Json::string("复核项不存在或无访问权限")
      failed.push(Json::object(f))
      continue
    }
    if high && decision == "retain" {
      high_risk_retain_blocked = high_risk_retain_blocked + 1
      let f : Map[String, Json] = Map([])
      f["itemId"] = Json::string(iid)
      f["code"] = Json::string("HIGH_RISK_BATCH_RETAIN_FORBIDDEN")
      f["message"] = Json::string("高敏权限禁止批量保留，请逐项人工复核确认")
      failed.push(Json::object(f))
      continue
    }

    let sub_body : Map[String, Json] = Map([])
    sub_body["decision"] = Json::string(decision)
    sub_body["reason"] = Json::string(reason)
    if body.get("validUntil") is Some(v) {
      sub_body["validUntil"] = v
    }
    if body.get("targetPermission") is Some(v) {
      sub_body["targetPermission"] = v
    }
    try {
      let r = self.decide_review_item(actor, iid, sub_body, req_id)
      succeeded.push(r)
    } catch {
      e => {
        let f : Map[String, Json] = Map([])
        f["itemId"] = Json::string(iid)
        f["code"] = Json::string(@plugin_kit.api_fail_code(e))
        f["message"] = Json::string(@plugin_kit.api_fail_message(e))
        failed.push(Json::object(f))
      }
    }
  }

  if succeeded.length() == 0 && high_risk_retain_blocked > 0 {
    raise @plugin_kit.BadRequest(
      "HIGH_RISK_BATCH_RETAIN_FORBIDDEN",
      "所选高敏权限禁止批量保留，请逐项人工确认",
    )
  }

  let res : Map[String, Json] = Map([])
  res["total"] = Json::number(item_ids.length().to_double())
  res["succeededCount"] = Json::number(succeeded.length().to_double())
  res["failedCount"] = Json::number(failed.length().to_double())
  res["succeeded"] = Json::array(succeeded)
  res["failed"] = Json::array(failed)
  Json::object(res)
}

///|
/// AR-02: Delegate / assign substitute reviewer. Strictly prohibits delegating to the principal (self-review)!
pub fn Store::delegate_review_item(
  self : Store,
  actor : AuthUser,
  item_id : String,
  body : Map[String, Json],
  req_id : String,
) -> Json raise @plugin_kit.ApiFail {
  if !(actor.is_admin || actor.is_campaign_owner || actor.is_manager || actor.is_resource_owner) {
    raise @plugin_kit.Forbidden("无权转交或指定替补复核人")
  }
  let to_id = json_int_opt(body, "toUserId", "to_user_id", 0)
  let to_name = json_str_opt(body, "toUserName", "to_user_name", "成员#\{to_id}")
    .trim()
    .to_owned()
  let reason = json_str(body, "reason", "").trim().to_owned()
  if to_id <= 0 {
    raise @plugin_kit.BadRequest("DELEGATE_TO_REQUIRED", "请指定替补/受托复核人 toUserId")
  }
  if reason == "" {
    raise @plugin_kit.BadRequest("REASON_REQUIRED", "转交/指派替补必须填写原因")
  }

  let q = prepare_stmt(
    self.conn,
    "SELECT ri.domain_id, ri.reviewer_id, ri.reviewer_name, ri.status, ri.row_version, p.principal_type, p.host_user_id, p.owner_id FROM review_items ri JOIN principals p ON p.id = ri.principal_id WHERE ri.id = ? AND ri.workspace_id = ?",
  )
  bind_str(q, 1, item_id)
  bind_str(q, 2, actor.workspace_id)
  let mut dom = ""
  let mut from_id = 0
  let mut from_name = ""
  let mut st = ""
  let mut cur_ver = 0
  let mut ptype = ""
  let mut host_uid = 0
  let mut owner_id = 0
  try {
    if q.step() {
      dom = col_str(q, 0)
      from_id = col_int(q, 1)
      from_name = col_str(q, 2)
      st = col_str(q, 3)
      cur_ver = col_int(q, 4)
      ptype = col_str(q, 5)
      host_uid = col_int(q, 6)
      owner_id = col_int(q, 7)
    }
  } catch {
    e => {
      finish_stmt(q)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(q)
  if dom == "" || !actor.can_access_domain(dom) {
    raise @plugin_kit.NotFound("复核项不存在或无访问权限")
  }
  // AR-02: Cannot delegate to the principal himself (or service account controller)!
  if is_self_review(to_id, ptype, host_uid, owner_id) {
    raise @plugin_kit.Forbidden("严禁转交给权限主体本人或该服务账号实际控制人（禁止自审）")
  }

  let now = @plugin_kit.now_iso()
  let del_id = self.next_id("del")
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    // Invalidate any prior active decisions when delegating back to pending
    let inv = prepare_stmt(
      self.conn,
      "UPDATE decisions SET is_active = 0, invalidated_reason = ? WHERE item_id = ? AND is_active = 1",
    )
    bind_str(inv, 1, "转交重审: \{reason}")
    bind_str(inv, 2, item_id)
    step_and_finalize(inv)

    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO delegations(id, workspace_id, domain_id, item_id, from_id, from_name, to_id, to_name, reason, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(ins, 1, del_id)
    bind_str(ins, 2, actor.workspace_id)
    bind_str(ins, 3, dom)
    bind_str(ins, 4, item_id)
    bind_int(ins, 5, if from_id > 0 { from_id } else { actor.userid })
    bind_str(ins, 6, if from_name != "" { from_name } else { actor.nickname })
    bind_int(ins, 7, to_id)
    bind_str(ins, 8, to_name)
    bind_str(ins, 9, reason)
    bind_str(ins, 10, now)
    step_and_finalize(ins)

    let upd = prepare_stmt(
      self.conn,
      "UPDATE review_items SET substitute_reviewer_id = ?, substitute_reviewer_name = ?, routing_status = 'ready', status = 'pending', final_decision = '', updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
    )
    bind_int(upd, 1, to_id)
    bind_str(upd, 2, to_name)
    bind_str(upd, 3, now)
    bind_str(upd, 4, item_id)
    bind_int(upd, 5, cur_ver)
    step_and_finalize(upd)

    self.append_audit(
      dom,
      "review_item",
      item_id,
      actor,
      "review_item.delegate",
      "{\"status\":\"\{st}\",\"fromId\":\{from_id}}",
      "{\"substituteReviewerId\":\{to_id},\"substituteReviewerName\":\"\{to_name}\",\"routingStatus\":\"ready\"}",
      reason,
      req_id,
    )
    self.enqueue_outbox(
      dom,
      "delegate-\{del_id}",
      to_id,
      "权限复核转交待办",
      "\{actor.nickname} 已将权限复核项指派给您作为替补复核人：\{reason}",
      "reviews",
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }

  let res : Map[String, Json] = Map([])
  res["delegationId"] = Json::string(del_id)
  res["itemId"] = Json::string(item_id)
  res["substituteReviewerId"] = Json::number(to_id.to_double())
  res["substituteReviewerName"] = Json::string(to_name)
  res["routingStatus"] = Json::string("ready")
  res["status"] = Json::string("pending")
  res["version"] = Json::number((cur_ver + 1).to_double())
  Json::object(res)
}

///|
/// AR-03: Independent conflict resolution for two-stage contradictory decisions.
/// Only after conflict is resolved does a revoke/downgrade generate a revocation task!
pub fn Store::resolve_review_conflict(
  self : Store,
  actor : AuthUser,
  item_id : String,
  body : Map[String, Json],
  req_id : String,
) -> Json raise @plugin_kit.ApiFail {
  if !(actor.is_admin || actor.is_campaign_owner) {
    raise @plugin_kit.Forbidden("仅独立复核活动负责人或系统管理员可裁定双阶段冲突")
  }
  let final_dec = json_str_opt(body, "finalDecision", "decision", "")
    .trim()
    .to_owned()
  let reason = json_str(body, "reason", "").trim().to_owned()
  let target_perm = json_str_opt(body, "targetPermission", "target_permission", "")
    .trim()
    .to_owned()
  let valid_until = json_str_opt(body, "validUntil", "valid_until", "")
    .trim()
    .to_owned()
  if !is_valid_decision(final_dec) {
    raise @plugin_kit.BadRequest("INVALID_DECISION", "裁定结果必须为 retain / revoke / downgrade / exception")
  }
  if reason == "" {
    raise @plugin_kit.BadRequest("REASON_REQUIRED", "冲突裁定必须填写书面理由")
  }
  if final_dec == "exception" && valid_until == "" {
    raise @plugin_kit.BadRequest("EXCEPTION_VALID_UNTIL_REQUIRED", "例外裁定必须填写有效期 validUntil")
  }

  let q = prepare_stmt(
    self.conn,
    "SELECT ri.domain_id, ri.campaign_id, ri.principal_id, ri.entitlement_id, ri.effective_key, ri.grant_paths_json, ri.status, ri.stage1_decision, ri.stage2_decision, ri.row_version, p.principal_type, p.host_user_id, p.owner_id FROM review_items ri JOIN principals p ON p.id = ri.principal_id WHERE ri.id = ? AND ri.workspace_id = ?",
  )
  bind_str(q, 1, item_id)
  bind_str(q, 2, actor.workspace_id)
  let mut dom = ""
  let mut camp_id = ""
  let mut principal_id = ""
  let mut entitlement_id = ""
  let mut eff_key = ""
  let mut paths_json = "[]"
  let mut item_st = ""
  let mut st1_dec = ""
  let mut st2_dec = ""
  let mut cur_ver = 0
  let mut ptype = ""
  let mut host_uid = 0
  let mut owner_id = 0
  try {
    if q.step() {
      dom = col_str(q, 0)
      camp_id = col_str(q, 1)
      principal_id = col_str(q, 2)
      entitlement_id = col_str(q, 3)
      eff_key = col_str(q, 4)
      paths_json = col_str(q, 5)
      item_st = col_str(q, 6)
      st1_dec = col_str(q, 7)
      st2_dec = col_str(q, 8)
      cur_ver = col_int(q, 9)
      ptype = col_str(q, 10)
      host_uid = col_int(q, 11)
      owner_id = col_int(q, 12)
    }
  } catch {
    e => {
      finish_stmt(q)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(q)
  if dom == "" || !actor.can_access_domain(dom) {
    raise @plugin_kit.NotFound("复核项不存在或无访问权限")
  }
  if item_st != "conflict" {
    raise @plugin_kit.Conflict("NOT_IN_CONFLICT", "当前复核项不在冲突队列中")
  }
  if is_self_review(actor.userid, ptype, host_uid, owner_id) {
    raise @plugin_kit.Forbidden("严禁裁定本人或本人控制服务账号的权限冲突")
  }

  let rcnt_stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(revision_no), 0) FROM decisions WHERE item_id = ?",
  )
  bind_str(rcnt_stmt, 1, item_id)
  let mut max_rev = 0
  try {
    if rcnt_stmt.step() {
      max_rev = col_int(rcnt_stmt, 0)
    }
  } catch {
    _ => ()
  }
  finish_stmt(rcnt_stmt)

  let dec_id = self.next_id("dec")
  let now = @plugin_kit.now_iso()
  let mut task_id = ""
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ins_d = prepare_stmt(
      self.conn,
      "INSERT INTO decisions(id, workspace_id, domain_id, item_id, revision_no, stage, decision, target_permission, reason, decider_id, decider_name, valid_until, is_active, invalidated_reason, created_at) VALUES(?, ?, ?, ?, ?, 'conflict_resolution', ?, ?, ?, ?, ?, ?, 1, '', ?)",
    )
    bind_str(ins_d, 1, dec_id)
    bind_str(ins_d, 2, actor.workspace_id)
    bind_str(ins_d, 3, dom)
    bind_str(ins_d, 4, item_id)
    bind_int(ins_d, 5, max_rev + 1)
    bind_str(ins_d, 6, final_dec)
    bind_str(ins_d, 7, target_perm)
    bind_str(ins_d, 8, reason)
    bind_int(ins_d, 9, actor.userid)
    bind_str(ins_d, 10, actor.nickname)
    bind_str(ins_d, 11, valid_until)
    bind_str(ins_d, 12, now)
    step_and_finalize(ins_d)

    let exc_st = if final_dec == "exception" { "approved" } else { "" }
    let upd = prepare_stmt(
      self.conn,
      "UPDATE review_items SET stage = 'conflict_resolution', status = 'decided', final_decision = ?, target_permission = ?, valid_until = ?, exception_status = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
    )
    bind_str(upd, 1, final_dec)
    bind_str(upd, 2, target_perm)
    bind_str(upd, 3, valid_until)
    bind_str(upd, 4, exc_st)
    bind_str(upd, 5, now)
    bind_str(upd, 6, item_id)
    bind_int(upd, 7, cur_ver)
    step_and_finalize(upd)

    if final_dec == "revoke" || final_dec == "downgrade" {
      task_id = self.ensure_revocation_task_tx(
        actor.workspace_id,
        dom,
        camp_id,
        item_id,
        dec_id,
        principal_id,
        entitlement_id,
        eff_key,
        final_dec,
        target_perm,
        paths_json,
        now,
      )
    }

    self.append_audit(
      dom,
      "review_item",
      item_id,
      actor,
      "review_item.resolve_conflict",
      "{\"stage1\":\"\{st1_dec}\",\"stage2\":\"\{st2_dec}\"}",
      "{\"finalDecision\":\"\{final_dec}\",\"revocationTaskId\":\"\{task_id}\"}",
      reason,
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
  res["itemId"] = Json::string(item_id)
  res["decisionId"] = Json::string(dec_id)
  res["status"] = Json::string("decided")
  res["finalDecision"] = Json::string(final_dec)
  res["revocationTaskId"] = Json::string(task_id)
  res["version"] = Json::number((cur_ver + 1).to_double())
  Json::object(res)
}

///|
/// Reopen a decided review item with explicit reason; invalidates previous active decision.
pub fn Store::reopen_review_item(
  self : Store,
  actor : AuthUser,
  item_id : String,
  body : Map[String, Json],
  req_id : String,
) -> Json raise @plugin_kit.ApiFail {
  if !(actor.is_admin || actor.is_campaign_owner) {
    raise @plugin_kit.Forbidden("仅管理员或复核活动负责人可重开复核项")
  }
  let reason = json_str(body, "reason", "").trim().to_owned()
  if reason == "" {
    raise @plugin_kit.BadRequest("REASON_REQUIRED", "重开复核项必须说明原因")
  }
  let q = prepare_stmt(
    self.conn,
    "SELECT domain_id, status, final_decision, row_version FROM review_items WHERE id = ? AND workspace_id = ?",
  )
  bind_str(q, 1, item_id)
  bind_str(q, 2, actor.workspace_id)
  let mut dom = ""
  let mut st = ""
  let mut prev_dec = ""
  let mut cur_ver = 0
  try {
    if q.step() {
      dom = col_str(q, 0)
      st = col_str(q, 1)
      prev_dec = col_str(q, 2)
      cur_ver = col_int(q, 3)
    }
  } catch {
    e => {
      finish_stmt(q)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(q)
  if dom == "" || !actor.can_access_domain(dom) {
    raise @plugin_kit.NotFound("复核项不存在或无访问权限")
  }
  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let inv = prepare_stmt(
      self.conn,
      "UPDATE decisions SET is_active = 0, invalidated_reason = ? WHERE item_id = ? AND is_active = 1",
    )
    bind_str(inv, 1, reason)
    bind_str(inv, 2, item_id)
    step_and_finalize(inv)

    let upd = prepare_stmt(
      self.conn,
      "UPDATE review_items SET status = 'reopened', stage = 'manager', final_decision = '', stage1_decision = '', stage2_decision = '', updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
    )
    bind_str(upd, 1, now)
    bind_str(upd, 2, item_id)
    bind_int(upd, 3, cur_ver)
    step_and_finalize(upd)

    self.append_audit(
      dom,
      "review_item",
      item_id,
      actor,
      "review_item.reopen",
      "{\"status\":\"\{st}\",\"finalDecision\":\"\{prev_dec}\"}",
      "{\"status\":\"reopened\"}",
      reason,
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
  res["itemId"] = Json::string(item_id)
  res["status"] = Json::string("reopened")
  res["version"] = Json::number((cur_ver + 1).to_double())
  Json::object(res)
}

///|
/// AR-05: Close campaign gate!
/// Blocks closing (returns blockers array) if ANY review item is undecided/in conflict,
/// ANY exception lacks valid_until, or ANY revocation task is not independently verified!
pub fn Store::close_campaign(
  self : Store,
  actor : AuthUser,
  campaign_id : String,
  req_id : String,
) -> Result[Json, Array[Json]] raise @plugin_kit.ApiFail {
  if !(actor.is_admin || actor.is_campaign_owner) {
    raise @plugin_kit.Forbidden("仅系统管理员或复核活动负责人可关闭复核活动")
  }
  let q = prepare_stmt(
    self.conn,
    "SELECT domain_id, status, frozen_grant_count, row_version FROM campaigns WHERE id = ? AND workspace_id = ?",
  )
  bind_str(q, 1, campaign_id)
  bind_str(q, 2, actor.workspace_id)
  let mut dom = ""
  let mut st = ""
  let mut frozen = 0
  let mut cur_ver = 0
  try {
    if q.step() {
      dom = col_str(q, 0)
      st = col_str(q, 1)
      frozen = col_int(q, 2)
      cur_ver = col_int(q, 3)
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
  if st == "closed" || st == "aborted" || st == "cancelled" {
    raise @plugin_kit.Conflict("CAMPAIGN_ALREADY_ENDED", "复核活动已处于终态 \{st}")
  }

  let blockers : Array[Json] = []
  // 1. Check review items not decided or missing exception expiry
  let iq = prepare_stmt(
    self.conn,
    "SELECT ri.id, ri.status, ri.routing_status, ri.final_decision, ri.valid_until, p.display_name, e.title FROM review_items ri JOIN principals p ON p.id = ri.principal_id JOIN entitlements e ON e.id = ri.entitlement_id WHERE ri.campaign_id = ?",
  )
  bind_str(iq, 1, campaign_id)
  try {
    while iq.step() {
      let iid = col_str(iq, 0)
      let ist = col_str(iq, 1)
      let rst = col_str(iq, 2)
      let fdec = col_str(iq, 3)
      let vuntil = col_str(iq, 4)
      let pname = col_str(iq, 5)
      let etitle = col_str(iq, 6)
      if ist != "decided" {
        let b : Map[String, Json] = Map([])
        b["type"] = Json::string("undecided_review_item")
        b["id"] = Json::string(iid)
        b["status"] = Json::string(ist)
        b["routingStatus"] = Json::string(rst)
        b["summary"] = Json::string("\{pname} · \{etitle} 尚未完成最终复核决定（\{ist}）")
        blockers.push(Json::object(b))
      } else if fdec == "exception" && vuntil == "" {
        let b : Map[String, Json] = Map([])
        b["type"] = Json::string("exception_missing_expiry")
        b["id"] = Json::string(iid)
        b["summary"] = Json::string("\{pname} · \{etitle} 例外缺少有效期")
        blockers.push(Json::object(b))
      }
    }
  } catch {
    e => {
      finish_stmt(iq)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(iq)

  // 2. Check revocation tasks not independently verified
  let rq = prepare_stmt(
    self.conn,
    "SELECT rt.id, rt.status, rt.latest_verification_result, p.display_name, e.title FROM revocation_tasks rt JOIN principals p ON p.id = rt.principal_id JOIN entitlements e ON e.id = rt.entitlement_id WHERE rt.campaign_id = ? AND rt.status != 'verified'",
  )
  bind_str(rq, 1, campaign_id)
  try {
    while rq.step() {
      let tid = col_str(rq, 0)
      let tst = col_str(rq, 1)
      let vres = col_str(rq, 2)
      let pname = col_str(rq, 3)
      let etitle = col_str(rq, 4)
      let b : Map[String, Json] = Map([])
      b["type"] = Json::string("unverified_revocation")
      b["id"] = Json::string(tid)
      b["status"] = Json::string(tst)
      b["verificationResult"] = Json::string(vres)
      b["summary"] = Json::string(
        "\{pname} · \{etitle} 回收任务尚未独立复验通过（当前状态: \{tst}）",
      )
      blockers.push(Json::object(b))
    }
  } catch {
    e => {
      finish_stmt(rq)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(rq)

  if blockers.length() > 0 {
    return Err(blockers)
  }

  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE campaigns SET status = 'closed', closed_at = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
  )
  bind_str(upd, 1, now)
  bind_str(upd, 2, now)
  bind_str(upd, 3, campaign_id)
  bind_int(upd, 4, cur_ver)
  step_and_finalize(upd)

  self.append_audit(
    dom,
    "campaign",
    campaign_id,
    actor,
    "campaign.close",
    "{\"status\":\"\{st}\"}",
    "{\"status\":\"closed\",\"frozenGrantCount\":\{frozen}}",
    "全部复核项已决定且全部回收项已独立核验通过，正式关闭活动",
    req_id,
  )
  Ok(self.get_campaign(actor, campaign_id))
}

///|
/// Abort an active campaign (preserves all decided records and outputs unfinished items list).
pub fn Store::abort_campaign(
  self : Store,
  actor : AuthUser,
  campaign_id : String,
  reason : String,
  req_id : String,
) -> Json raise @plugin_kit.ApiFail {
  if !(actor.is_admin || actor.is_campaign_owner) {
    raise @plugin_kit.Forbidden("仅管理员或复核活动负责人可中止活动")
  }
  if reason.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest("ABORT_REASON_REQUIRED", "中止活动必须说明书面原因")
  }
  let q = prepare_stmt(
    self.conn,
    "SELECT domain_id, status, row_version FROM campaigns WHERE id = ? AND workspace_id = ?",
  )
  bind_str(q, 1, campaign_id)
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
    raise @plugin_kit.NotFound("复核活动不存在或无访问权限")
  }
  if st == "closed" || st == "aborted" || st == "cancelled" {
    raise @plugin_kit.Conflict("CAMPAIGN_ALREADY_ENDED", "活动已处于终态 \{st}")
  }

  let next_st = if st == "draft" || st == "ready" { "cancelled" } else { "aborted" }
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE campaigns SET status = ?, abort_reason = ?, closed_at = ?, updated_at = ?, row_version = row_version + 1 WHERE id = ? AND row_version = ?",
  )
  bind_str(upd, 1, next_st)
  bind_str(upd, 2, reason)
  bind_str(upd, 3, now)
  bind_str(upd, 4, now)
  bind_str(upd, 5, campaign_id)
  bind_int(upd, 6, cur_ver)
  step_and_finalize(upd)

  self.append_audit(
    dom,
    "campaign",
    campaign_id,
    actor,
    "campaign.\{next_st}",
    "{\"status\":\"\{st}\"}",
    "{\"status\":\"\{next_st}\"}",
    reason,
    req_id,
  )
  self.get_campaign(actor, campaign_id)
}

///|
/// AR-07: Sweep expired time-boxed exceptions.
/// Transitions exception_status -> 'expired' and creates EXACTLY ONE deduplicated supplemental re-review
/// campaign & review item per expired exception (never duplicates across restarts or repeated sweeps!).
pub fn Store::sweep_expired_exceptions(
  self : Store,
  as_of_ymd : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let q = prepare_stmt(
    self.conn,
    "SELECT ri.id, ri.domain_id, ri.campaign_id, c.code, c.system_id, c.baseline_snapshot_id, c.owner_id, c.owner_name, c.default_manager_id, c.default_manager_name, c.default_resource_owner_id, c.default_resource_owner_name, ri.grant_id, ri.effective_key, ri.grant_paths_json, ri.principal_id, ri.entitlement_id, ri.reviewer_id, ri.reviewer_name, ri.substitute_reviewer_id, ri.substitute_reviewer_name, ri.valid_until, ri.is_high_risk, p.display_name, e.title FROM review_items ri JOIN campaigns c ON c.id = ri.campaign_id JOIN principals p ON p.id = ri.principal_id JOIN entitlements e ON e.id = ri.entitlement_id WHERE ri.final_decision = 'exception' AND ri.exception_status = 'approved' AND ri.exception_supplement_created = 0 AND ri.valid_until != '' AND ri.valid_until < ?",
  )
  bind_str(q, 1, as_of_ymd)

  let expired_rows : Array[Map[String, Json]] = []
  try {
    while q.step() {
      let m : Map[String, Json] = Map([])
      m["id"] = Json::string(col_str(q, 0))
      m["domainId"] = Json::string(col_str(q, 1))
      m["campaignId"] = Json::string(col_str(q, 2))
      m["campaignCode"] = Json::string(col_str(q, 3))
      m["systemId"] = Json::string(col_str(q, 4))
      m["snapshotId"] = Json::string(col_str(q, 5))
      m["ownerId"] = Json::number(col_int(q, 6).to_double())
      m["ownerName"] = Json::string(col_str(q, 7))
      m["defMgrId"] = Json::number(col_int(q, 8).to_double())
      m["defMgrName"] = Json::string(col_str(q, 9))
      m["defRoId"] = Json::number(col_int(q, 10).to_double())
      m["defRoName"] = Json::string(col_str(q, 11))
      m["grantId"] = Json::string(col_str(q, 12))
      m["effectiveKey"] = Json::string(col_str(q, 13))
      m["grantPathsJson"] = Json::string(col_str(q, 14))
      m["principalId"] = Json::string(col_str(q, 15))
      m["entitlementId"] = Json::string(col_str(q, 16))
      m["reviewerId"] = Json::number(col_int(q, 17).to_double())
      m["reviewerName"] = Json::string(col_str(q, 18))
      m["subId"] = Json::number(col_int(q, 19).to_double())
      m["subName"] = Json::string(col_str(q, 20))
      m["validUntil"] = Json::string(col_str(q, 21))
      m["isHighRisk"] = Json::boolean(col_bool(q, 22))
      m["displayName"] = Json::string(col_str(q, 23))
      m["entitlementTitle"] = Json::string(col_str(q, 24))
      expired_rows.push(m)
    }
  } catch {
    e => {
      finish_stmt(q)
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(q)

  let mut created_cnt = 0
  let now = @plugin_kit.now_iso()
  for r in expired_rows {
    let ri_id = json_str(r, "id", "")
    let dom = json_str(r, "domainId", DEFAULT_DOMAIN_ID)
    let parent_cid = json_str(r, "campaignId", "")
    let sup_code = "SUP-EXP-\{ri_id}"

    exec_sql(self.conn, "BEGIN IMMEDIATE;")
    try {
      // Double-check atomic flag inside transaction
      let chk = prepare_stmt(
        self.conn,
        "SELECT exception_supplement_created FROM review_items WHERE id = ?",
      )
      bind_str(chk, 1, ri_id)
      let mut already = true
      let has_row = chk.step() catch { _ => false }
      if has_row {
        already = col_bool(chk, 0)
      }
      finish_stmt(chk)
      if already {
        exec_sql(self.conn, "ROLLBACK;")
        continue
      }

      let upd = prepare_stmt(
        self.conn,
        "UPDATE review_items SET exception_status = 'expired', exception_supplement_created = 1, updated_at = ?, row_version = row_version + 1 WHERE id = ?",
      )
      bind_str(upd, 1, now)
      bind_str(upd, 2, ri_id)
      step_and_finalize(upd)

      let sup_cid = self.next_id("cmp-sup")
      let pname = json_str(r, "displayName", "")
      let etitle = json_str(r, "entitlementTitle", "")
      let vuntil = json_str(r, "validUntil", "")
      let ins_c = prepare_stmt(
        self.conn,
        "INSERT OR IGNORE INTO campaigns(id, workspace_id, domain_id, code, title, period_label, system_id, baseline_snapshot_id, scope_json, two_stage, owner_id, owner_name, default_manager_id, default_manager_name, default_resource_owner_id, default_resource_owner_name, cutoff_at, due_at, status, frozen_grant_count, parent_campaign_id, is_supplemental, abort_reason, closed_at, created_at, updated_at, row_version) VALUES(?, ?, ?, ?, ?, 'EXCEPTION-RENEWAL', ?, ?, '{\"trigger\":\"exception_expired\"}', 1, ?, ?, ?, ?, ?, ?, ?, ?, 'running', 1, ?, 1, '', '', ?, ?, 1)",
      )
      bind_str(ins_c, 1, sup_cid)
      bind_str(ins_c, 2, DEFAULT_WORKSPACE_ID)
      bind_str(ins_c, 3, dom)
      bind_str(ins_c, 4, sup_code)
      bind_str(ins_c, 5, "例外到期补充复核：\{pname} · \{etitle}（原到期 \{vuntil}）")
      bind_str(ins_c, 6, json_str(r, "systemId", ""))
      bind_str(ins_c, 7, json_str(r, "snapshotId", ""))
      bind_int(ins_c, 8, json_int(r, "ownerId", 1001))
      bind_str(ins_c, 9, json_str(r, "ownerName", "卢燕"))
      bind_int(ins_c, 10, json_int(r, "defMgrId", 1002))
      bind_str(ins_c, 11, json_str(r, "defMgrName", "周明"))
      bind_int(ins_c, 12, json_int(r, "defRoId", 1001))
      bind_str(ins_c, 13, json_str(r, "defRoName", "卢燕"))
      bind_str(ins_c, 14, now)
      bind_str(ins_c, 15, as_of_ymd)
      bind_str(ins_c, 16, parent_cid)
      bind_str(ins_c, 17, now)
      bind_str(ins_c, 18, now)
      step_and_finalize(ins_c)

      let sup_ri = self.next_id("ri-sup")
      let ins_ri = prepare_stmt(
        self.conn,
        "INSERT INTO review_items(id, workspace_id, domain_id, campaign_id, grant_id, effective_key, grant_paths_json, principal_id, entitlement_id, stage, reviewer_id, reviewer_name, substitute_reviewer_id, substitute_reviewer_name, routing_status, status, final_decision, target_permission, valid_until, exception_status, exception_supplement_created, stage1_decision, stage1_decider_id, stage1_decider_name, stage1_reason, stage2_decision, stage2_decider_id, stage2_decider_name, stage2_reason, is_high_risk, created_at, updated_at, row_version) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 'supplemental', ?, ?, ?, ?, 'ready', 'pending', '', '', '', '', 0, '', 0, '', '', '', 0, '', '', ?, ?, ?, 1)",
      )
      bind_str(ins_ri, 1, sup_ri)
      bind_str(ins_ri, 2, DEFAULT_WORKSPACE_ID)
      bind_str(ins_ri, 3, dom)
      bind_str(ins_ri, 4, sup_cid)
      bind_str(ins_ri, 5, json_str(r, "grantId", ""))
      bind_str(ins_ri, 6, json_str(r, "effectiveKey", ""))
      bind_str(ins_ri, 7, json_str(r, "grantPathsJson", "[]"))
      bind_str(ins_ri, 8, json_str(r, "principalId", ""))
      bind_str(ins_ri, 9, json_str(r, "entitlementId", ""))
      bind_int(ins_ri, 10, json_int(r, "reviewerId", 1002))
      bind_str(ins_ri, 11, json_str(r, "reviewerName", "周明"))
      bind_int(ins_ri, 12, json_int(r, "subId", 0))
      bind_str(ins_ri, 13, json_str(r, "subName", ""))
      bind_bool(ins_ri, 14, json_bool(r, "isHighRisk", false))
      bind_str(ins_ri, 15, now)
      bind_str(ins_ri, 16, now)
      step_and_finalize(ins_ri)

      self.enqueue_outbox(
        dom,
        "exp-sup-\{ri_id}",
        json_int(r, "reviewerId", 1002),
        "权限例外已到期：请完成补充复核",
        "\{pname} 的「\{etitle}」限期例外已于 \{vuntil} 到期，已生成唯一补充复核任务。",
        "reviews",
      )
      exec_sql(self.conn, "COMMIT;")
      created_cnt = created_cnt + 1
    } catch {
      e => {
        exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
        raise e
      }
    }
  }
  created_cnt
}
