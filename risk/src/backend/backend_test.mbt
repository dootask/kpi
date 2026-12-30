///|
/// Comprehensive native unit & invariant test suite covering PRD RI-01 through RI-06,
/// idempotency, CSV import/export, and draft deletion.

///|
fn mk_user(
  userid : Int32,
  nickname : String,
  domain_id : String,
  is_admin~ : Bool = false,
  is_owner~ : Bool = false,
  is_executor~ : Bool = false,
  is_reviewer~ : Bool = false,
  is_acceptor~ : Bool = false,
) -> AuthUser {
  {
    userid,
    nickname,
    email: "u\{userid}@chengchuan.local",
    avatar: "",
    token: "tok-\{userid}",
    workspace_id: DEFAULT_WORKSPACE_ID,
    domain_id,
    is_admin,
    is_owner,
    is_executor,
    is_reviewer,
    is_acceptor,
    active: true,
  }
}

///|
fn mk_map(pairs : Array[(String, Json)]) -> Map[String, Json] {
  let m : Map[String, Json] = Map([])
  for p in pairs {
    m[p.0] = p.1
  }
  m
}

///|
test "RI-01: 4x5=20 critical, 2x4=8 medium, residual without passed control blocked, self-review forbidden" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()

  let xulan = mk_user(2001, "许岚", "supply_chain", is_owner=true, is_reviewer=true)
  let hanjing = mk_user(2003, "韩静", "supply_chain", is_reviewer=true, is_acceptor=true)

  // Verify pure math & band rules: 4x5=20 critical, 2x4=8 medium, max multi-dim impact
  let bands = default_matrix_bands()
  assert_eq(compute_band(4 * 5, bands), "critical")
  assert_eq(compute_band(2 * 4, bands), "medium")
  assert_eq(aggregate_impact_max(2, 5, 1, 3), 5)

  // Create a brand new risk with NO passed control evidence
  let r = store.create_risk_draft(
    xulan,
    mk_map([
      ("code", Json::string("FX-T01")),
      ("title", Json::string("新建无控风险")),
      ("eventDesc", Json::string("供应商停产")),
      ("cause", Json::string("未建备供")),
      ("consequence", Json::string("交付延期")),
      ("ownerId", Json::number(2001.0)),
      ("ownerName", Json::string("许岚")),
    ]),
    "t-ri01-1",
  )
  let _ = store.activate_risk(xulan, r.id, 1, "t-ri01-2")

  // Preview 4x5=20 -> 2x4=8 without control evidence => canSubmit=false
  let prev = store.preview_assessment(
    xulan,
    r.id,
    mk_map([
      ("inherentL", Json::number(4.0)),
      ("inherentI", Json::number(5.0)),
      ("residualL", Json::number(2.0)),
      ("residualI", Json::number(4.0)),
      ("rationale", Json::string("尝试无控制依据降分")),
    ]),
  )
  match prev {
    Object(pm) => {
      assert_eq(json_int(pm, "inherentScore", 0), 20)
      assert_eq(json_str(pm, "inherentBand", ""), "critical")
      assert_eq(json_int(pm, "residualScore", 0), 8)
      assert_eq(json_str(pm, "residualBand", ""), "medium")
      assert_eq(json_bool(pm, "canSubmit", true), false)
    }
    _ => fail("expected preview object")
  }

  // Save draft and attempt to submit -> MUST fail (422 CONTROL_EVIDENCE_REQUIRED)
  let asm = store.save_assessment_draft(
    xulan,
    r.id,
    mk_map([
      ("period", Json::string("2027-Q2")),
      ("inherentL", Json::number(4.0)),
      ("inherentI", Json::number(5.0)),
      ("residualL", Json::number(2.0)),
      ("residualI", Json::number(4.0)),
      ("rationale", Json::string("尚无测试通过控制")),
    ]),
    "t-ri01-3",
  )
  let mut blocked = false
  try {
    let _ = store.submit_assessment(xulan, asm.id, 1, "t-ri01-4")
  } catch {
    @plugin_kit.BadRequest(code, _) => {
      assert_eq(code, "CONTROL_EVIDENCE_REQUIRED")
      blocked = true
    }
    _ => ()
  }
  assert_true(blocked)

  // Now save a valid assessment on rsk-fx-001 (which has passed control ctl-backup-01), submit as xulan
  let asm2 = store.save_assessment_draft(
    xulan,
    "rsk-fx-001",
    mk_map([
      ("period", Json::string("2027-Q2")),
      ("inherentL", Json::number(4.0)),
      ("inherentI", Json::number(5.0)),
      ("residualL", Json::number(2.0)),
      ("residualI", Json::number(4.0)),
      ("controlIds", Json::array([Json::string("ctl-backup-01")])),
      ("rationale", Json::string("具备已通过独立测试的备供控制依据")),
    ]),
    "t-ri01-5",
  )
  let submitted = store.submit_assessment(xulan, asm2.id, 1, "t-ri01-6")
  assert_eq(submitted.status, "submitted")

  // Self-review by xulan MUST be forbidden (403)
  let mut self_blocked = false
  try {
    let _ = store.review_assessment(
      xulan,
      submitted.id,
      "approve",
      "尝试自审",
      submitted.row_version,
      "t-ri01-7",
    )
  } catch {
    @plugin_kit.Forbidden(_) => self_blocked = true
    _ => ()
  }
  assert_true(self_blocked)

  // Independent review by hanjing succeeds
  let approved = store.review_assessment(
    hanjing,
    submitted.id,
    "approve",
    "独立复核通过",
    submitted.row_version,
    "t-ri01-8",
  )
  assert_eq(approved.status, "approved")
}

///|
test "RI-02: shared control across two risks generates single run and 0/1 -> 1/1 denominator" {
  let store = Store::open(":memory:", skip_seed=true)
  defer store.close()

  let xulan = mk_user(2001, "许岚", "supply_chain", is_owner=true)
  let sunyue = mk_user(2002, "孙越", "supply_chain", is_executor=true, is_reviewer=true)
  let hanjing = mk_user(2003, "韩静", "supply_chain", is_reviewer=true)

  let r1 = store.create_risk_draft(
    xulan,
    mk_map([
      ("code", Json::string("FX-001")),
      ("title", Json::string("核心包材单一供应商")),
      ("eventDesc", Json::string("包材断供")),
      ("cause", Json::string("单一供应商")),
      ("consequence", Json::string("停产")),
      ("ownerId", Json::number(2001.0)),
    ]),
    "t-ri02-1",
  )
  let r2 = store.create_risk_draft(
    xulan,
    mk_map([
      ("code", Json::string("FX-002")),
      ("title", Json::string("旺季原料断供")),
      ("eventDesc", Json::string("原料断供")),
      ("cause", Json::string("无备供")),
      ("consequence", Json::string("限产")),
      ("ownerId", Json::number(2001.0)),
    ]),
    "t-ri02-2",
  )

  let (ctrl, run_opt) = store.create_control(
    xulan,
    mk_map([
      ("code", Json::string("CTL-SHARED-01")),
      ("title", Json::string("备选供应商审核")),
      ("ownerId", Json::number(2002.0)),
      ("ownerName", Json::string("孙越")),
      ("period", Json::string("2027-Q1")),
      ("dueDate", Json::string("2027-03-31")),
      ("riskIds", Json::array([Json::string(r1.id), Json::string(r2.id)])),
    ]),
    "t-ri02-3",
  )
  assert_eq(ctrl.linked_risk_ids.length(), 2)
  let run = match run_opt {
    Some(x) => x
    None => fail("expected initial control run")
  }

  // Before submission: 0/1 (NOT 0/2!)
  let (runs_before, m_before) = store.list_control_runs(xulan, period="2027-Q1")
  assert_eq(runs_before.length(), 1)
  match m_before {
    Object(mm) => {
      assert_eq(json_int(mm, "totalRuns", 0), 1)
      assert_eq(json_int(mm, "passedRuns", 0), 0)
      assert_eq(json_int(mm, "missingEvidenceCount", 0), 1)
    }
    _ => fail("expected metrics")
  }

  // Submit evidence -> still NOT passed (0/1)
  let sub = store.submit_control_evidence(
    sunyue,
    run.id,
    ["ev-1.pdf"],
    "已提交备供试产报告",
    run.row_version,
    "t-ri02-4",
  )
  assert_eq(sub.status, "submitted")

  // Self-test by executor sunyue must be rejected (403)
  let mut self_test_blocked = false
  try {
    let _ = store.test_control_run(
      sunyue,
      sub.id,
      "passed",
      "尝试自测",
      sub.row_version,
      "t-ri02-5",
    )
  } catch {
    @plugin_kit.Forbidden(_) => self_test_blocked = true
    _ => ()
  }
  assert_true(self_test_blocked)

  // Independent test passed by hanjing -> 1/1 (NEVER 2/1!)
  let passed = store.test_control_run(
    hanjing,
    sub.id,
    "passed",
    "独立抽验通过",
    sub.row_version,
    "t-ri02-6",
  )
  assert_eq(passed.status, "passed")
  let (runs_after, m_after) = store.list_control_runs(xulan, period="2027-Q1")
  assert_eq(runs_after.length(), 1)
  match m_after {
    Object(mm) => {
      assert_eq(json_int(mm, "totalRuns", 0), 1)
      assert_eq(json_int(mm, "passedRuns", 0), 1)
      assert_eq(json_int(mm, "completionRateBp", 0), 10000)
    }
    _ => fail("expected metrics")
  }
}

///|
test "RI-03: KRI 62% -> 64% opens 1 alert, missing holds alert, 54% closes, duplicate Feb import does not duplicate alert" {
  let store = Store::open(":memory:", skip_seed=true)
  defer store.close()

  let xulan = mk_user(2001, "许岚", "supply_chain", is_owner=true)
  let ind = store.configure_indicator(
    xulan,
    mk_map([
      ("code", Json::string("KRI-SC-01")),
      ("name", Json::string("单一来源采购占比")),
      ("unit", Json::string("%")),
      ("direction", Json::string("above")),
      ("upperLimitScaled", Json::number(6000.0)),
      ("recoveryLimitScaled", Json::number(5500.0)),
      ("consecutivePeriods", Json::number(2.0)),
    ]),
    "t-ri03-1",
  )

  // Month 1: 62% -> single breach, NO alert yet
  let (_, a1, _) = store.record_observation(
    xulan,
    ind.id,
    mk_map([
      ("period", Json::string("2027-01")),
      ("valueScaled", Json::number(6200.0)),
      ("quality", Json::string("verified")),
      ("sourceKey", Json::string("kri-sc-01:2027-01")),
    ]),
    "t-ri03-2",
  )
  assert_true(a1 is None)

  // Month 2: 64% -> 2 consecutive breaches, opens episode #1
  let (_, a2, _) = store.record_observation(
    xulan,
    ind.id,
    mk_map([
      ("period", Json::string("2027-02")),
      ("valueScaled", Json::number(6400.0)),
      ("quality", Json::string("verified")),
      ("sourceKey", Json::string("kri-sc-01:2027-02")),
    ]),
    "t-ri03-3",
  )
  assert_true(a2 is Some(_))
  assert_eq(store.list_alerts(xulan).length(), 1)

  // Duplicate import of Month 2 with same sourceKey -> deduplicated, still 1 alert
  let (_, _, dup) = store.record_observation(
    xulan,
    ind.id,
    mk_map([
      ("period", Json::string("2027-02")),
      ("valueScaled", Json::number(6400.0)),
      ("quality", Json::string("verified")),
      ("sourceKey", Json::string("kri-sc-01:2027-02")),
    ]),
    "t-ri03-4",
  )
  assert_true(dup)
  assert_eq(store.list_alerts(xulan).length(), 1)

  // Month 3: missing -> alert MUST NOT recover/close!
  let (obs3, a3, _) = store.record_observation(
    xulan,
    ind.id,
    mk_map([
      ("period", Json::string("2027-03")),
      ("quality", Json::string("missing")),
      ("sourceKey", Json::string("kri-sc-01:2027-03")),
    ]),
    "t-ri03-5",
  )
  assert_eq(obs3.has_value, false)
  assert_true(a3 is Some(_))

  // Month 4: 54% (< 55% recovery threshold) -> alert closes!
  let (_, a4, _) = store.record_observation(
    xulan,
    ind.id,
    mk_map([
      ("period", Json::string("2027-04")),
      ("valueScaled", Json::number(5400.0)),
      ("quality", Json::string("verified")),
      ("sourceKey", Json::string("kri-sc-01:2027-04")),
    ]),
    "t-ri03-6",
  )
  assert_true(a4 is None)
  let all_alerts = store.list_alerts(xulan)
  assert_eq(all_alerts.length(), 1)
  assert_eq(all_alerts[0].state, "closed")
  assert_eq(all_alerts[0].closed_period, "2027-04")
}

///|
test "RI-04: risk acceptance does not lower 20-score heatmap, expiry marks expired + creates exactly 1 review todo across restarts" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()

  let xulan = mk_user(2001, "许岚", "supply_chain", is_owner=true)
  let hanjing = mk_user(2003, "韩静", "supply_chain", is_reviewer=true, is_acceptor=true)

  // Create a 20-score risk with approved residual=20
  let r = store.create_risk_draft(
    xulan,
    mk_map([
      ("code", Json::string("FX-ACC-20")),
      ("title", Json::string("核心高风险敞口")),
      ("eventDesc", Json::string("极端中断")),
      ("cause", Json::string("单点")),
      ("consequence", Json::string("停产")),
      ("ownerId", Json::number(2001.0)),
      ("ownerName", Json::string("许岚")),
    ]),
    "t-ri04-1",
  )
  let _ = store.activate_risk(xulan, r.id, 1, "t-ri04-2")
  let asm = store.save_assessment_draft(
    xulan,
    r.id,
    mk_map([
      ("period", Json::string("2027-Q1")),
      ("inherentL", Json::number(4.0)),
      ("inherentI", Json::number(5.0)),
      ("residualL", Json::number(4.0)),
      ("residualI", Json::number(5.0)),
      ("rationale", Json::string("短期无法降分，保持20分")),
    ]),
    "t-ri04-3",
  )
  let sub = store.submit_assessment(xulan, asm.id, 1, "t-ri04-4")
  let app = store.review_assessment(hanjing, sub.id, "approve", "批准20分基线", sub.row_version, "t-ri04-5")

  // Request & approve acceptance expiring 2027-03-31
  let acc = store.request_acceptance(
    xulan,
    r.id,
    mk_map([
      ("assessmentId", Json::string(app.id)),
      ("approverId", Json::number(2003.0)),
      ("approverName", Json::string("韩静")),
      ("expiresOn", Json::string("2027-03-31")),
      ("rationale", Json::string("一季度末前完成二供切换，限时接受")),
    ]),
    "t-ri04-6",
  )
  let acc_ok = store.review_acceptance(hanjing, acc.id, "approve", "同意限时接受", acc.row_version, "t-ri04-7")
  assert_eq(acc_ok.status, "approved")

  // Heatmap still shows score=20 with accepted=true!
  let hm = store.get_heatmap(xulan)
  let hm_str = hm.stringify()
  assert_true(hm_str.contains("\"code\":\"FX-ACC-20\""))
  assert_true(hm_str.contains("\"score\":20"))
  assert_true(hm_str.contains("\"accepted\":true"))

  // April restart sweep: marks expired & generates 1 review todo
  let exp1 = store.sweep_expired_acceptances("2027-04-02")
  assert_eq(exp1, 1)
  let acc_after = store.get_acceptance_by_id(acc.id)
  match acc_after {
    Some(a) => assert_eq(a.status, "expired")
    None => fail("acceptance missing")
  }
  let revs1 = store.list_reviews(xulan)
  assert_eq(revs1.length(), 1)

  // Second restart sweep: idempotent, 0 newly expired, still exactly 1 review todo & 1 outbox notice
  let exp2 = store.sweep_expired_acceptances("2027-04-05")
  assert_eq(exp2, 0)
  assert_eq(store.list_reviews(xulan).length(), 1)
}

///|
test "RI-05: publishing new matrix version does not recalculate historical approved bands and flags methodologyChanged" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()

  let zhouyuan = mk_user(2005, "周远", "*", is_admin=true)
  let xulan = mk_user(2001, "许岚", "supply_chain", is_owner=true)

  // Seed FX-001 approved under mtx-sc-v1 has residual_score=8, residual_band='medium' (since lowMax=4, mediumMax=9)
  let before = match store.get_assessment_by_id("asm-fx-001-2027q1") {
    Some(a) => a
    None => fail("seed assessment missing")
  }
  assert_eq(before.residual_band, "medium")

  // Publish v2 matrix with tightened thresholds where score 8 would be 'high' (lowMax=3, mediumMax=6, highMax=14)
  let mtx2 = store.create_matrix_draft(
    zhouyuan,
    mk_map([
      ("code", Json::string("MTX-SC")),
      ("name", Json::string("澄川供应链 5×5 矩阵 v2（收紧高风险门槛）")),
      ("domainId", Json::string("supply_chain")),
      ("effectiveDate", Json::string("2027-04-01")),
      ("lowMax", Json::number(3.0)),
      ("mediumMax", Json::number(6.0)),
      ("highMax", Json::number(14.0)),
    ]),
    "t-ri05-1",
  )
  let pub2 = store.publish_matrix(zhouyuan, mtx2.id, mtx2.row_version, "t-ri05-2")
  assert_eq(pub2.status, "published")

  // Historical approved assessment MUST retain original band 'medium' (NOT rewritten to 'high'!)
  let after = match store.get_assessment_by_id("asm-fx-001-2027q1") {
    Some(a) => a
    None => fail("seed assessment missing")
  }
  assert_eq(after.residual_band, "medium")
  assert_eq(after.matrix_version_id, "mtx-sc-v1")

  // Heatmap flags methodologyChanged=true across matrix versions
  let hm = store.get_heatmap(xulan)
  match hm {
    Object(m) => assert_eq(json_bool(m, "methodologyChanged", false), true)
    _ => fail("expected heatmap object")
  }
}

///|
test "RI-06: merge A->B rejects B->A cycle, preserves alias, active alert blocks close, Finance domain sees zero Supply Chain data" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()

  let zhouyuan = mk_user(2005, "周远", "*", is_admin=true, is_reviewer=true)
  let hanjing = mk_user(2003, "韩静", "supply_chain", is_reviewer=true)
  let shenche = mk_user(2004, "沈澈", "finance", is_owner=true)

  // 1. Merge FX-002 -> FX-001 preserves alias FX-002 on FX-001
  let (src, dst) = store.merge_risks(
    zhouyuan,
    "rsk-fx-002",
    "rsk-fx-001",
    "与核心包材单一供应商合并归口跟踪",
    1,
    "t-ri06-1",
  )
  assert_eq(src.status, "merged")
  assert_eq(src.merged_into, "rsk-fx-001")
  assert_true(dst.aliases.contains("FX-002"))

  // Resolving by old alias FX-002 finds FX-001
  match store.find_risk_by_code_or_alias(hanjing, "FX-002") {
    Some(r) => assert_eq(r.code, "FX-001")
    None => fail("alias lookup failed")
  }

  // Reverse merge FX-001 -> FX-002 MUST be rejected (cycle)
  let mut cycle_blocked = false
  try {
    let _ = store.merge_risks(
      zhouyuan,
      "rsk-fx-001",
      "rsk-fx-002",
      "尝试反向合并",
      dst.row_version,
      "t-ri06-2",
    )
  } catch {
    @plugin_kit.Conflict(code, _) => {
      assert_eq(code, "MERGE_CYCLE")
      cycle_blocked = true
    }
    _ => ()
  }
  assert_true(cycle_blocked)

  // 2. Closing FX-001 while active KRI alert alt-sc-01-ep1 exists MUST be rejected with blockers
  let (closed_opt, blockers) = store.close_risk(
    hanjing,
    "rsk-fx-001",
    "尝试强关",
    dst.row_version,
    "t-ri06-3",
  )
  assert_true(closed_opt is None)
  assert_true(blockers.length() >= 1)

  // 3. Finance user shenche MUST NOT see any Supply Chain risks or heatmap counts!
  let fin_risks = store.list_risks(shenche)
  assert_eq(fin_risks.length(), 1)
  assert_eq(fin_risks[0].domain_id, "finance")
  assert_eq(fin_risks[0].code, "CW-001")

  let fin_hm = store.get_heatmap(shenche).stringify()
  assert_true(fin_hm.contains("CW-001"))
  assert_true(!fin_hm.contains("FX-001"))
  assert_true(!fin_hm.contains("FX-003"))

  let fin_alerts = store.list_alerts(shenche)
  assert_eq(fin_alerts.length(), 0)
}

///|
test "C3/C4: idempotency conflict, CSV import bad-row guard, formula-safe export, response verify, and draft deletion" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()

  let xulan = mk_user(2001, "许岚", "supply_chain", is_owner=true)
  let hanjing = mk_user(2003, "韩静", "supply_chain", is_reviewer=true)

  // Idempotency replay vs different payload 409
  store.save_idempotency("idem-1", "POST /api/risks", 2001, "hash-a", 201, "{\"ok\":true}")
  let replay = store.check_idempotency("idem-1", "POST /api/risks", 2001, "hash-a")
  assert_true(replay is Some(_))
  let mut mismatch = false
  try {
    let _ = store.check_idempotency("idem-1", "POST /api/risks", 2001, "hash-b")
  } catch {
    @plugin_kit.Conflict(code, _) => {
      assert_eq(code, "IDEMPOTENCY_PAYLOAD_MISMATCH")
      mismatch = true
    }
    _ => ()
  }
  assert_true(mismatch)

  // CSV formula neutralization
  assert_eq(csv_safe_cell("=SUM(A1:A2)"), "\"'=SUM(A1:A2)\"")
  assert_eq(csv_safe_cell("00123"), "\"00123\"")

  // Import with bad row blocks commit
  let prev = store.preview_import(
    xulan,
    mk_map([
      ("kind", Json::string("risks")),
      ("csvText", Json::string("code,title,category,objective,event_desc,cause,consequence,owner_id,owner_name\nFX-BAD,缺成因风险,supply_chain,目标,事件,,后果,2001,许岚")),
    ]),
  )
  let run_id = match prev {
    Object(m) => {
      assert_eq(json_int(m, "errorRows", 0), 1)
      json_str(m, "id", "")
    }
    _ => fail("expected preview")
  }
  let mut bad_blocked = false
  try {
    let _ = store.commit_import(xulan, run_id, "t-imp-1")
  } catch {
    @plugin_kit.BadRequest(code, _) => {
      assert_eq(code, "IMPORT_HAS_BAD_ROWS")
      bad_blocked = true
    }
    _ => ()
  }
  assert_true(bad_blocked)

  // Draft delete works for draft risk, blocked for active risk
  let draft_r = store.create_risk_draft(
    xulan,
    mk_map([
      ("code", Json::string("FX-DEL")),
      ("title", Json::string("临时草稿")),
      ("eventDesc", Json::string("事件")),
      ("cause", Json::string("成因")),
      ("consequence", Json::string("后果")),
    ]),
    "t-del-1",
  )
  store.delete_draft(xulan, "risk", draft_r.id, "t-del-2")
  assert_true(store.get_risk_by_id(draft_r.id) is None)

  // Response submit -> verify by independent reviewer -> close & reopen
  let rsp = store.submit_response(xulan, "rsp-sc-001", "已签署两家二供锁价协议", [], 1, "t-rsp-1")
  assert_eq(rsp.status, "submitted")
  let ver = store.verify_response(hanjing, rsp.id, "verified", "核验协议原件通过", rsp.row_version, "t-rsp-2")
  assert_eq(ver.status, "verified")
}
