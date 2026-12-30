///|
/// Comprehensive MoonBit 1.0 Native test suite for Access Review covering AR-01 through AR-07,
/// C3 idempotency & version locking, cross-domain isolation, credential blocking, and AI guard.

///|
fn make_user(
  userid : Int32,
  nickname : String,
  domain_id : String,
  is_admin~ : Bool = false,
  is_campaign_owner~ : Bool = false,
  is_manager~ : Bool = false,
  is_resource_owner~ : Bool = false,
  is_executor~ : Bool = false,
  is_verifier~ : Bool = false,
  is_auditor~ : Bool = false,
  is_ai_agent~ : Bool = false,
) -> AuthUser {
  {
    userid,
    nickname,
    email: "u\{userid}@yuanhang.demo",
    avatar: "",
    token: "tok-\{userid}",
    workspace_id: DEFAULT_WORKSPACE_ID,
    domain_id,
    is_admin,
    is_campaign_owner,
    is_manager,
    is_resource_owner,
    is_executor,
    is_verifier,
    is_auditor,
    is_ai_agent,
    active: true,
  }
}

///|
fn user_luyan() -> AuthUser {
  make_user(
    1001,
    "卢燕",
    "erp_core",
    is_admin=true,
    is_campaign_owner=true,
    is_resource_owner=true,
  )
}

///|
fn user_zhouming() -> AuthUser {
  make_user(1002, "周明", "erp_core", is_manager=true)
}

///|
fn user_yaosen() -> AuthUser {
  make_user(1003, "姚森", "erp_core", is_executor=true)
}

///|
fn user_yeqiao() -> AuthUser {
  make_user(1004, "叶乔", "erp_core", is_verifier=true)
}

///|
fn user_shenning_auditor() -> AuthUser {
  make_user(1005, "沈宁", "erp_core", is_auditor=true)
}

///|
fn user_fangzhou_fin() -> AuthUser {
  make_user(1009, "方舟", "finance_isolated", is_auditor=true)
}

///|
fn open_mem_store() -> Store raise @plugin_kit.ApiFail {
  Store::open(":memory:", skip_seed=false)
}

///|
test "AR-01: snapshot preview detects terminated, ownerless service account & expiring external without auto-deletion, rejects password fields" {
  let store = open_mem_store()
  defer store.close()
  let luyan = user_luyan()

  // 1. Seeded Q1-BASE anomalies are preserved (never auto-deleted)
  let anomalies = store.list_principals(luyan, anomaly_only=true)
  assert_eq(anomalies.length(), 3)

  // 2. Preview CSV with terminated, ownerless service account, expiring external
  let csv = "source_key,external_account_id,display_name,principal_type,host_user_id,owner_id,owner_name,department,employment_status,account_expires_at,resource_key,permission_key,entitlement_title,risk_level,grant_path\n" +
    "K1,emp-term-1,离职张某,employee,2001,1002,周明,采购部,terminated,2026-12-20,erp.export,export,导出,high,group:采购组\n" +
    "K2,svc-orphan-1,svc-orphan-1,service_account,0,0,,平台服务,active,,erp.report,read,报表,medium,service:cron\n" +
    "K3,ext-soon-1,外部顾问李某,external,2002,1002,周明,外部顾问,expiring,2027-02-20,erp.vendor,read,对账,medium,direct\n"
  let body : Map[String, Json] = Map([])
  body["systemId"] = Json::string("sys-erp-demo")
  body["externalKey"] = Json::string("Q1-CHECK")
  body["csvText"] = Json::string(csv)

  let prev = store.preview_snapshot(luyan, body)
  match prev {
    Object(m) => {
      assert_eq(json_int(m, "terminatedCount", 0), 1)
      assert_eq(json_int(m, "orphanCount", 0), 1)
      assert_eq(json_int(m, "expiringCount", 0), 1)
      assert_eq(json_int(m, "autoDeletedCount", 99), 0)
      assert_true(json_bool(m, "canCommit", false))
    }
    _ => fail("expected preview object")
  }

  // 3. Reject CSV containing password column
  let bad_csv = "source_key,external_account_id,password,resource_key,permission_key\nB1,u1,secret123,r1,p1\n"
  let bad_body : Map[String, Json] = Map([])
  bad_body["systemId"] = Json::string("sys-erp-demo")
  bad_body["csvText"] = Json::string(bad_csv)
  let mut rejected = false
  try {
    let _ = store.preview_snapshot(luyan, bad_body)
  } catch {
    e => rejected = @plugin_kit.api_fail_code(e) == "CREDENTIAL_FIELD_FORBIDDEN"
  }
  assert_true(rejected)

  // 4. Draft campaign preview surfaces missing-owner item before start
  let camp_prev = store.preview_campaign(luyan, "cmp-2027-q2-draft", Map([]))
  match camp_prev {
    Object(m) =>
      match m.get("missingOwnerItems") {
        Some(Array(arr)) => assert_true(arr.length() >= 1)
        _ => fail("expected missingOwnerItems array")
      }
    _ => fail("expected campaign preview object")
  }
}

///|
test "AR-02: strict self-review prohibition & mandatory substitute before decidable state" {
  let store = open_mem_store()
  defer store.close()
  let luyan = user_luyan()
  let zhouming = user_zhouming()

  // 1. Zhou Ming cannot decide his own approval entitlement even when substitute is assigned
  let dec_body : Map[String, Json] = Map([])
  dec_body["decision"] = Json::string("retain")
  dec_body["reason"] = Json::string("本人审批必需")
  let mut self_blocked = false
  try {
    let _ = store.decide_review_item(zhouming, "ri-q1-zhouming", dec_body, "r1")
  } catch {
    e => self_blocked = @plugin_kit.api_fail_status(e) == 403
  }
  assert_true(self_blocked)

  // 2. Start draft campaign WITHOUT assigning substitute for Zhou Ming -> item must stay self_review_blocked and undecidable
  let started = store.start_campaign(luyan, "cmp-2027-q2-draft", Map([]), "r2")
  let _ = started
  let q2_items = store.list_review_items(luyan, campaign_id="cmp-2027-q2-draft")
  let mut zhou_item_id = ""
  let mut zhou_routing = ""
  let mut zhou_status = ""
  for it in q2_items {
    if it is Object(m) && json_str(m, "externalAccountId", "") == "yh-zhouming" {
      zhou_item_id = json_str(m, "id", "")
      zhou_routing = json_str(m, "routingStatus", "")
      zhou_status = json_str(m, "status", "")
    }
  }
  assert_true(zhou_item_id != "")
  assert_eq(zhou_routing, "self_review_blocked")
  assert_eq(zhou_status, "pending") // Never auto-retained!

  // Even Lu Yan cannot decide it until substitute is explicitly assigned
  let mut blocked_no_sub = false
  try {
    let _ = store.decide_review_item(luyan, zhou_item_id, dec_body, "r3")
  } catch {
    e =>
      blocked_no_sub = @plugin_kit.api_fail_code(e) == "SELF_REVIEW_SUBSTITUTE_REQUIRED"
  }
  assert_true(blocked_no_sub)

  // Delegating back to Zhou Ming himself is forbidden
  let bad_del : Map[String, Json] = Map([])
  bad_del["toUserId"] = Json::number(1002.0)
  bad_del["toUserName"] = Json::string("周明")
  bad_del["reason"] = Json::string("尝试自指")
  let mut del_self_blocked = false
  try {
    let _ = store.delegate_review_item(luyan, zhou_item_id, bad_del, "r4")
  } catch {
    e => del_self_blocked = @plugin_kit.api_fail_status(e) == 403
  }
  assert_true(del_self_blocked)

  // Assigning substitute Lu Yan (1001) unblocks item so Lu Yan can decide
  let ok_del : Map[String, Json] = Map([])
  ok_del["toUserId"] = Json::number(1001.0)
  ok_del["toUserName"] = Json::string("卢燕")
  ok_del["reason"] = Json::string("自审回避，由替补负责人卢燕接办")
  let del_res = store.delegate_review_item(luyan, zhou_item_id, ok_del, "r5")
  match del_res {
    Object(m) => assert_eq(json_str(m, "routingStatus", ""), "ready")
    _ => fail("expected delegation result")
  }
  let ok_dec = store.decide_review_item(luyan, zhou_item_id, dec_body, "r6")
  match ok_dec {
    Object(m) => assert_true(json_str(m, "decisionId", "") != "")
    _ => fail("expected decision result")
  }
}

///|
test "AR-03: high-risk forbids batch retain; two-stage contradiction enters conflict queue & blocks revocation task until resolved" {
  let store = open_mem_store()
  defer store.close()
  let luyan = user_luyan()
  let zhouming = user_zhouming()

  // 1. Batch retain on high-risk item `ri-q1-zhouming` must be rejected
  let batch_body : Map[String, Json] = Map([])
  batch_body["itemIds"] = Json::array([Json::string("ri-q1-zhouming")])
  batch_body["decision"] = Json::string("retain")
  batch_body["reason"] = Json::string("批量保留测试")
  let mut batch_rejected = false
  try {
    let _ = store.batch_decide_review_items(luyan, batch_body, "r-b1")
  } catch {
    e =>
      batch_rejected = @plugin_kit.api_fail_code(e) == "HIGH_RISK_BATCH_RETAIN_FORBIDDEN"
  }
  assert_true(batch_rejected)

  // 2. Two-stage conflict on high-risk item:
  // Start Q2 campaign with substitute for Zhou Ming, then Stage 1 (manager) retains while Stage 2 (resource_owner) revokes -> enters conflict queue!
  let start_body : Map[String, Json] = Map([])
  let subs : Map[String, Json] = Map([])
  subs["yh-zhouming"] = Json::number(1001.0)
  start_body["substitutes"] = Json::object(subs)
  let _ = store.start_campaign(luyan, "cmp-2027-q2-draft", start_body, "r-s2")

  let q2_items = store.list_review_items(luyan, campaign_id="cmp-2027-q2-draft")
  let mut gufeng_id = ""
  for it in q2_items {
    if it is Object(m) && json_str(m, "externalAccountId", "") == "yh-gufeng" {
      gufeng_id = json_str(m, "id", "")
    }
  }
  assert_true(gufeng_id != "")

  // Stage 1: Manager Zhou Ming says `retain`
  let st1 : Map[String, Json] = Map([])
  st1["stage"] = Json::string("manager")
  st1["decision"] = Json::string("retain")
  st1["reason"] = Json::string("经理暂留")
  let r1 = store.decide_review_item(zhouming, gufeng_id, st1, "r-c1")
  match r1 {
    Object(m) => assert_eq(json_str(m, "status", ""), "pending")
    _ => fail("expected pending awaiting stage 2")
  }

  // Stage 2: Resource owner Lu Yan says `revoke` -> contradiction -> conflict queue & NO revocation task!
  let st2 : Map[String, Json] = Map([])
  st2["stage"] = Json::string("resource_owner")
  st2["decision"] = Json::string("revoke")
  st2["reason"] = Json::string("资源负责人要求撤销")
  let r2 = store.decide_review_item(luyan, gufeng_id, st2, "r-c2")
  match r2 {
    Object(m) => {
      assert_eq(json_str(m, "status", ""), "conflict")
      assert_eq(json_str(m, "revocationTaskId", "x"), "")
    }
    _ => fail("expected conflict")
  }

  // Execution list generation MUST NOT include unresolved conflict item
  let exl = store.create_execution_list(luyan, "cmp-2027-q2-draft", Map([]), "r-c3")
  match exl {
    Object(m) => {
      assert_eq(json_int(m, "itemCount", -1), 0)
      assert_eq(json_int(m, "conflictExcludedCount", 0), 1)
    }
    _ => fail("expected execution list")
  }

  // Independent conflict resolution -> now generates revocation task!
  let res_body : Map[String, Json] = Map([])
  res_body["finalDecision"] = Json::string("revoke")
  res_body["reason"] = Json::string("独立裁定：员工已离职，采纳更严格撤销结论")
  let resolved = store.resolve_review_conflict(luyan, gufeng_id, res_body, "r-c4")
  match resolved {
    Object(m) => {
      assert_eq(json_str(m, "status", ""), "decided")
      assert_true(json_str(m, "revocationTaskId", "") != "")
    }
    _ => fail("expected resolved conflict with revocation task")
  }
}

///|
test "AR-04: dual inheritance paths require BOTH paths removed and confirmed by complete snapshot" {
  let store = open_mem_store()
  defer store.close()
  let luyan = user_luyan()
  let yaosen = user_yaosen()
  let yeqiao = user_yeqiao()

  // Seeded `rev-q1-gufeng` has requiredPaths = ["group:采购组", "group:历史导出组"]
  // 1. IT Yao Sen removes only "group:采购组" and reports done
  let rep1 : Map[String, Json] = Map([])
  rep1["result"] = Json::string("reported_done")
  rep1["removedPaths"] = Json::array([Json::string("group:采购组")])
  rep1["notes"] = Json::string("已移除采购组")
  let _ = store.report_revocation_execution(yaosen, "rev-q1-gufeng", rep1, "r-v1")

  // Commit snapshot S1 where "group:历史导出组" STILL exists
  let s1_body : Map[String, Json] = Map([])
  s1_body["systemId"] = Json::string("sys-erp-demo")
  s1_body["externalKey"] = Json::string("Q1-CHECK-PARTIAL-REMOVAL")
  s1_body["isComplete"] = Json::boolean(true)
  let g_rem : Map[String, Json] = Map([])
  g_rem["sourceKey"] = Json::string("S1-GF-P2")
  g_rem["externalAccountId"] = Json::string("yh-gufeng")
  g_rem["displayName"] = Json::string("顾峰（已离职）")
  g_rem["principalType"] = Json::string("employee")
  g_rem["employmentStatus"] = Json::string("terminated")
  g_rem["resourceKey"] = Json::string("erp.ledger_export")
  g_rem["permissionKey"] = Json::string("export_all")
  g_rem["riskLevel"] = Json::string("high")
  g_rem["grantPath"] = Json::string("group:历史导出组")
  s1_body["grants"] = Json::array([Json::object(g_rem)])
  let snap1 = store.commit_snapshot(luyan, s1_body, "r-v2")
  let snap1_id = match snap1 {
    Object(m) => json_str(m, "id", "")
    _ => ""
  }

  // Ye Qiao verifies against snap1 -> MUST FAIL because "group:历史导出组" still grants export!
  let v1_body : Map[String, Json] = Map([])
  v1_body["snapshotId"] = Json::string(snap1_id)
  let v1 = store.verify_revocation_execution(yeqiao, "rev-q1-gufeng", v1_body, "r-v3")
  match v1 {
    Object(m) => {
      assert_eq(json_str(m, "result", ""), "failed")
      assert_eq(json_str(m, "taskStatus", ""), "failed")
      assert_eq(json_str_array(m, "remainingPaths").length(), 1)
    }
    _ => fail("expected failed verification")
  }

  // 2. Yao Sen now removes "group:历史导出组" too, and a complete snapshot S2 has neither path
  let rep2 : Map[String, Json] = Map([])
  rep2["result"] = Json::string("reported_done")
  rep2["removedPaths"] = Json::array([Json::string("group:历史导出组")])
  rep2["notes"] = Json::string("已移除历史导出组")
  let _ = store.report_revocation_execution(yaosen, "rev-q1-gufeng", rep2, "r-v4")

  let s2_body : Map[String, Json] = Map([])
  s2_body["systemId"] = Json::string("sys-erp-demo")
  s2_body["externalKey"] = Json::string("Q1-CHECK-CLEAN")
  s2_body["isComplete"] = Json::boolean(true)
  let g_other : Map[String, Json] = Map([])
  g_other["sourceKey"] = Json::string("S2-CL-1")
  g_other["externalAccountId"] = Json::string("yh-chenlin")
  g_other["displayName"] = Json::string("陈琳")
  g_other["principalType"] = Json::string("employee")
  g_other["resourceKey"] = Json::string("erp.purchase_order")
  g_other["permissionKey"] = Json::string("read")
  g_other["riskLevel"] = Json::string("low")
  g_other["grantPath"] = Json::string("direct:采购专员岗位")
  s2_body["grants"] = Json::array([Json::object(g_other)])
  let snap2 = store.commit_snapshot(luyan, s2_body, "r-v5")
  let snap2_id = match snap2 {
    Object(m) => json_str(m, "id", "")
    _ => ""
  }

  // Ye Qiao verifies against complete clean snapshot -> MUST BE VERIFIED!
  let v2_body : Map[String, Json] = Map([])
  v2_body["snapshotId"] = Json::string(snap2_id)
  let v2 = store.verify_revocation_execution(yeqiao, "rev-q1-gufeng", v2_body, "r-v6")
  match v2 {
    Object(m) => {
      assert_eq(json_str(m, "result", ""), "verified")
      assert_eq(json_str(m, "taskStatus", ""), "verified")
      assert_eq(json_str_array(m, "remainingPaths").length(), 0)
    }
    _ => fail("expected verified result")
  }
}

///|
test "AR-05: 100% review coverage with 50% revocation completion blocks campaign close with 422 blockers" {
  let store = open_mem_store()
  defer store.close()
  let luyan = user_luyan()
  let yaosen = user_yaosen()
  let yeqiao = user_yeqiao()

  // Complete the remaining 2 undecided items in cmp-2027-q1:
  // 1) Assign owner for svc-report-demo, delegate to Lu Yan, decide `revoke` (2nd revocation task!)
  let _ = store.assign_principal_owner(luyan, "pr-svc-report", 1002, "周明", "r-5a")
  let del_svc : Map[String, Json] = Map([])
  del_svc["toUserId"] = Json::number(1001.0)
  del_svc["toUserName"] = Json::string("卢燕")
  del_svc["reason"] = Json::string("指定替补复核服务账号")
  let _ = store.delegate_review_item(luyan, "ri-q1-svc", del_svc, "r-5b")
  let dec_svc : Map[String, Json] = Map([])
  dec_svc["decision"] = Json::string("revoke")
  dec_svc["reason"] = Json::string("无主历史服务账号回收")
  let _ = store.decide_review_item(luyan, "ri-q1-svc", dec_svc, "r-5c")

  // 2) Decide Zhou Ming's high-risk item (2-stage: stage 1 & stage 2 retain by substitute Lu Yan)
  let dec_zm1 : Map[String, Json] = Map([])
  dec_zm1["stage"] = Json::string("manager")
  dec_zm1["decision"] = Json::string("retain")
  dec_zm1["reason"] = Json::string("替补复核：采购部经理审批必需")
  let _ = store.decide_review_item(luyan, "ri-q1-zhouming", dec_zm1, "r-5d")
  let dec_zm2 : Map[String, Json] = Map([])
  dec_zm2["stage"] = Json::string("resource_owner")
  dec_zm2["decision"] = Json::string("retain")
  dec_zm2["reason"] = Json::string("资源负责人确认保留")
  let _ = store.decide_review_item(luyan, "ri-q1-zhouming", dec_zm2, "r-5e")

  // Verify ONLY 1 of the 2 revocation tasks (Gu Feng verified, svc-report-demo still pending)
  let s_clean : Map[String, Json] = Map([])
  s_clean["systemId"] = Json::string("sys-erp-demo")
  s_clean["externalKey"] = Json::string("Q1-HALF-REV")
  s_clean["isComplete"] = Json::boolean(true)
  s_clean["allowEmpty"] = Json::boolean(true)
  s_clean["grants"] = Json::array([])
  let sc = store.commit_snapshot(luyan, s_clean, "r-5f")
  let sc_id = match sc {
    Object(m) => json_str(m, "id", "")
    _ => ""
  }
  let rep : Map[String, Json] = Map([])
  rep["result"] = Json::string("reported_done")
  rep["removedPaths"] = Json::array([
    Json::string("group:采购组"),
    Json::string("group:历史导出组"),
  ])
  let _ = store.report_revocation_execution(yaosen, "rev-q1-gufeng", rep, "r-5g")
  let ver : Map[String, Json] = Map([])
  ver["snapshotId"] = Json::string(sc_id)
  let _ = store.verify_revocation_execution(yeqiao, "rev-q1-gufeng", ver, "r-5h")

  // Check metrics: review coverage = 100%, revocation completion = 50%!
  let camp = store.get_campaign(luyan, "cmp-2027-q1")
  match camp {
    Object(m) => {
      assert_eq(json_int(m, "reviewDenominator", 0), 5)
      assert_eq(json_int(m, "decidedCount", 0), 5)
      assert_eq(json_int(m, "revocationTotal", 0), 2)
      assert_eq(json_int(m, "revocationVerified", 0), 1)
    }
    _ => fail("expected campaign")
  }
  let metrics = store.get_review_metrics(luyan, campaign_id="cmp-2027-q1")
  match metrics {
    Object(m) => {
      assert_eq(m.get("reviewCoverageRate"), Some(Json::number(100.0)))
      assert_eq(m.get("revocationCompletionRate"), Some(Json::number(50.0)))
    }
    _ => fail("expected metrics")
  }

  // Close campaign MUST BE BLOCKED!
  match store.close_campaign(luyan, "cmp-2027-q1", "r-5i") {
    Ok(_) => fail("campaign close must be blocked when revocation completion is 50%")
    Err(blockers) => assert_eq(blockers.length(), 1)
  }
}

///|
test "AR-06: drift creates supplemental review without altering original denominator; partial snapshot missing is unknown" {
  let store = open_mem_store()
  defer store.close()
  let luyan = user_luyan()
  let yeqiao = user_yeqiao()

  // 1. Commit a PARTIAL snapshot exporting only one department ("物流部") + 1 newly drifted grant
  let ps : Map[String, Json] = Map([])
  ps["systemId"] = Json::string("sys-erp-demo")
  ps["externalKey"] = Json::string("Q1-PARTIAL-DRIFT")
  ps["isComplete"] = Json::boolean(false)
  ps["coverageManifest"] = Json::string("仅导出物流部部分快照")
  ps["coveredDepartments"] = Json::array([Json::string("物流部")])
  let g_new : Map[String, Json] = Map([])
  g_new["sourceKey"] = Json::string("DRIFT-001")
  g_new["externalAccountId"] = Json::string("yh-new-ops")
  g_new["displayName"] = Json::string("林航")
  g_new["principalType"] = Json::string("employee")
  g_new["department"] = Json::string("物流部")
  g_new["resourceKey"] = Json::string("erp.warehouse")
  g_new["permissionKey"] = Json::string("admin_write")
  g_new["entitlementTitle"] = Json::string("仓储台账高敏修改")
  g_new["riskLevel"] = Json::string("high")
  g_new["grantPath"] = Json::string("direct:临时授权")
  ps["grants"] = Json::array([Json::object(g_new)])
  let snap = store.commit_snapshot(luyan, ps, "r-6a")
  let snap_id = match snap {
    Object(m) => json_str(m, "id", "")
    _ => ""
  }

  // 2. Verify Gu Feng's revocation against this PARTIAL snapshot -> MUST be `unknown`, NOT `verified`!
  let vb : Map[String, Json] = Map([])
  vb["snapshotId"] = Json::string(snap_id)
  let vres = store.verify_revocation_execution(yeqiao, "rev-q1-gufeng", vb, "r-6b")
  match vres {
    Object(m) => {
      assert_eq(json_str(m, "result", ""), "unknown")
      assert_true(json_str(m, "taskStatus", "") != "verified")
    }
    _ => fail("expected unknown result for partial snapshot")
  }

  // 3. Preview drift -> detects 1 added drift and marks missing grants as unknown (not absent_confirmed)
  let dprev = store.preview_permission_drift(luyan, "cmp-2027-q1", snap_id)
  match dprev {
    Object(m) => {
      assert_eq(json_int(m, "driftCount", 0), 1)
      assert_true(json_int(m, "unknownMissingCount", 0) > 0)
      assert_eq(json_int(m, "absentConfirmedCount", 99), 0)
      assert_eq(json_int(m, "originalCampaignDenominator", 0), 5)
    }
    _ => fail("expected drift preview")
  }

  // 4. Create supplemental review -> original campaign denominator stays 5!
  let sb : Map[String, Json] = Map([])
  sb["newSnapshotId"] = Json::string(snap_id)
  let sup = store.create_supplemental_review(luyan, "cmp-2027-q1", sb, "r-6c")
  match sup {
    Object(m) => assert_eq(json_int(m, "originalCampaignDenominator", 0), 5)
    _ => fail("expected supplemental result")
  }
  let orig = store.get_campaign(luyan, "cmp-2027-q1")
  match orig {
    Object(m) => assert_eq(json_int(m, "frozenGrantCount", 0), 5)
    _ => fail("expected original campaign")
  }
}

///|
test "AR-07: exception expiry creates supplemental review ONCE; IT cannot self-verify; auditor & cross-domain isolation" {
  let store = open_mem_store()
  defer store.close()
  let yaosen = user_yaosen()
  let shenning = user_shenning_auditor()
  let fangzhou = user_fangzhou_fin()

  // 1. External consultant Bai Lan exception expires on 2027-02-15 -> sweep as of 2027-03-01 creates EXACTLY 1 supplemental review
  let c1 = store.sweep_expired_exceptions("2027-03-01")
  assert_eq(c1, 1)
  // Second sweep (e.g. after process restart) creates 0 duplicates!
  let c2 = store.sweep_expired_exceptions("2027-03-02")
  assert_eq(c2, 0)

  // 2. IT executor Yao Sen CANNOT verify his own revocation task `rev-q1-gufeng`
  let vb : Map[String, Json] = Map([])
  vb["result"] = Json::string("verified")
  let mut self_verify_blocked = false
  try {
    let _ = store.verify_revocation_execution(yaosen, "rev-q1-gufeng", vb, "r-7a")
  } catch {
    e => self_verify_blocked = @plugin_kit.api_fail_status(e) == 403
  }
  assert_true(self_verify_blocked)

  // 3. Auditor Shen Ning can read summary & redacted snapshot, CANNOT decide
  let snap_aud = store.get_snapshot(shenning, "snap-q1-base")
  match snap_aud {
    Object(m) => assert_true(json_bool(m, "redacted", false))
    _ => fail("expected redacted snapshot for auditor")
  }
  let mut aud_blocked = false
  let dec_b : Map[String, Json] = Map([])
  dec_b["decision"] = Json::string("retain")
  dec_b["reason"] = Json::string("越权尝试")
  try {
    let _ = store.decide_review_item(shenning, "ri-q1-zhouming", dec_b, "r-7b")
  } catch {
    e => aud_blocked = @plugin_kit.api_fail_status(e) == 403
  }
  assert_true(aud_blocked)

  // 4. Cross-domain isolation: Finance domain user Fang Zhou gets neutral 404 for erp_core campaign & zero erp_core items
  let fin_camps = store.list_campaigns(fangzhou)
  assert_eq(fin_camps.length(), 0)
  let mut cross_dom_404 = false
  try {
    let _ = store.get_campaign(fangzhou, "cmp-2027-q1")
  } catch {
    e => cross_dom_404 = @plugin_kit.api_fail_status(e) == 404
  }
  assert_true(cross_dom_404)

  // 5. CSV formula injection safety & AI human-only guard
  assert_true(csv_safe_cell("=CMD()").has_prefix("'="))
  let ai_user = make_user(
    1001,
    "AI助手",
    "erp_core",
    is_admin=true,
    is_ai_agent=true,
  )
  let mut ai_blocked = false
  try {
    require_human(ai_user)
  } catch {
    e => ai_blocked = @plugin_kit.api_fail_status(e) == 403
  }
  assert_true(ai_blocked)
}

///|
test "C3 idempotency replay & payload mismatch 409" {
  let store = open_mem_store()
  defer store.close()
  store.save_idempotency("idem-1", "POST /api/systems", 1001, "hash-a", 201, "{\"id\":\"s1\"}")
  match store.check_idempotency("idem-1", "POST /api/systems", 1001, "hash-a") {
    Some((code, _)) => assert_eq(code, 201)
    None => fail("expected replay hit")
  }
  let mut conflict_409 = false
  try {
    let _ = store.check_idempotency("idem-1", "POST /api/systems", 1001, "hash-b")
  } catch {
    e => conflict_409 = @plugin_kit.api_fail_status(e) == 409
  }
  assert_true(conflict_409)
}
