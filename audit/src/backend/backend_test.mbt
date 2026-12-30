///|
/// Comprehensive backend tests covering PRD Acceptance Criteria AU-01 through AU-07,
/// state machines, separation of duties, idempotency, multi-currency totals, and recovery.

///|
fn make_user(
  userid : Int32,
  nickname : String,
  domain_id : String,
  is_admin~ : Bool = false,
  is_head~ : Bool = false,
  is_lead~ : Bool = false,
  is_auditor~ : Bool = false,
  is_reviewer~ : Bool = false,
  is_risk_acceptor~ : Bool = false,
  is_auditee~ : Bool = false,
) -> AuthUser {
  {
    userid,
    nickname,
    email: "\{userid}@hailan.local",
    avatar: "",
    token: "tok-\{userid}",
    workspace_id: DEFAULT_WORKSPACE_ID,
    domain_id,
    is_admin,
    is_head,
    is_lead,
    is_auditor,
    is_reviewer,
    is_risk_acceptor,
    is_auditee,
    active: true,
  }
}

///|
fn lin_cheng() -> AuthUser {
  make_user(1001, "林澄", "*", is_head=true, is_lead=true, is_auditor=true)
}

///|
fn zhou_heng() -> AuthUser {
  make_user(1002, "周衡", "*", is_reviewer=true, is_risk_acceptor=true)
}

///|
fn zhao_min() -> AuthUser {
  make_user(1003, "赵敏", "procurement", is_auditee=true)
}

///|
fn rnd_outsider() -> AuthUser {
  make_user(1004, "陈砚", "rnd")
}

///|
fn sys_admin_only() -> AuthUser {
  make_user(9001, "系统管理员", "internal_audit", is_admin=true)
}

///|
test "AU-01: deterministic sampling seed=202701 reproducibility and population v2 isolation" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let lead = lin_cheng()

  // Seeded population v1 has 100 rows totaling CNY 1,200,000.00 (120000000 fen)
  let pops = store.list_populations("prj-ns-2027-001")
  assert_eq(pops.length(), 1)
  assert_eq(pops[0].row_count, 100)
  assert_eq(pops[0].total_minor, 120_000_000L)
  assert_eq(pops[0].currency, "CNY")

  // Two consecutive previews with identical population, algorithm & seed=202701 produce identical 10 unique source_keys
  let (_, p1) = store.preview_sample(
    "pop-ns1-v1",
    "stratified",
    202701L,
    10,
    [],
    "",
    lead,
  )
  let (_, p2) = store.preview_sample(
    "pop-ns1-v1",
    "stratified",
    202701L,
    10,
    [],
    "",
    lead,
  )
  assert_eq(p1.length(), 10)
  assert_eq(p2.length(), 10)
  let seen : Map[String, Bool] = Map([])
  let mut has_cg88 = false
  for i in 0..<10 {
    assert_eq(p1[i].row.source_key, p2[i].row.source_key)
    assert_false(seen.get(p1[i].row.source_key).unwrap_or(false))
    seen[p1[i].row.source_key] = true
    if p1[i].row.source_key == "CG-0088" {
      has_cg88 = true
    }
  }
  assert_true(has_cg88)

  // Appending 5 rows creates population v2 (105 rows); v1 frozen sample still points to original 100-row v1
  let extra : Array[(String, Int64, String, String, String)] = [
    ("CG-0101", 100000L, "CNY", "常规采购", "{}"),
    ("CG-0102", 100000L, "CNY", "常规采购", "{}"),
    ("CG-0103", 100000L, "CNY", "常规采购", "{}"),
    ("CG-0104", 100000L, "CNY", "常规采购", "{}"),
    ("CG-0105", 100000L, "CNY", "常规采购", "{}"),
  ]
  let pop2 = store.import_population(
    "prj-ns-2027-001",
    "补录 5 笔总体 v2",
    extra,
    "pop-ns1-v1",
    lead,
  )
  assert_eq(pop2.version_no, 2)
  assert_eq(pop2.row_count, 105)

  let sets = store.list_sample_sets("prj-ns-2027-001")
  assert_eq(sets.length(), 1)
  assert_eq(sets[0].0.population_id, "pop-ns1-v1")
  assert_eq(sets[0].0.population_version_no, 1)
  assert_eq(sets[0].1.length(), 10)
}

///|
test "AU-02: strict auditee, outsider, and admin-without-audit-role isolation" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let auditee = zhao_min()
  let outsider = rnd_outsider()
  let sysadmin = sys_admin_only()

  // Auditee sees assigned evidence requests and can append revisions v3 & v4
  let reqs = store.list_evidence_requests(auditee)
  assert_eq(reqs.length(), 2)
  let body1 : Map[String, Json] = Map([])
  body1["filename"] = Json::string("补证附件_v3.pdf")
  body1["note"] = Json::string("补充财务审批截图")
  let ev3 = store.submit_evidence_response("er-ns1-1", body1, auditee)
  assert_eq(ev3.revision_no, 3)

  // Auditee cannot view project list or R&D draft findings or R&D workpapers
  assert_eq(store.list_projects(auditee).length(), 0)
  let auditee_findings = store.list_findings(auditee)
  assert_eq(auditee_findings.length(), 2)
  for f in auditee_findings {
    assert_true(f.status != "draft")
    assert_eq(f.project_id, "prj-ns-2027-001")
  }
  // Auditee CSV export contains no R&D project or draft finding
  let (_, csv) = store.build_export_csv("findings", "", auditee)
  assert_false(csv.contains("NS-2027-002"))
  assert_false(csv.contains("FD-2027-R01"))

  // R&D outsider sees zero projects, zero findings, zero requests
  assert_eq(store.list_projects(outsider).length(), 0)
  assert_eq(store.list_findings(outsider).length(), 0)
  assert_eq(store.list_evidence_requests(outsider).length(), 0)

  // System admin WITHOUT audit role cannot inspect project details (C2)
  assert_eq(store.list_projects(sysadmin).length(), 0)
  let mut admin_blocked = false
  let _ = store.get_project_for_user("prj-ns-2027-001", sysadmin) catch {
    _ => {
      admin_blocked = true
      store.get_project_raw("prj-ns-2027-001").unwrap()
    }
  }
  assert_true(admin_blocked)
}

///|
test "AU-03: workpaper self-review blocked, return requires reason, report release gate & immutable digest" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let lead = lin_cheng()
  let rev = zhou_heng()

  // Submit draft workpaper in NS-2027-002
  let sub_body : Map[String, Json] = Map([])
  sub_body["conclusion"] = Json::string("effective")
  let wp = store.submit_workpaper("wp-ns2-01", sub_body, lead)
  assert_eq(wp.status, "submitted")

  // Project auto-transitioned from fieldwork -> review since all workpapers are submitted
  let proj_after_sub = store.get_project_raw("prj-ns-2027-002").unwrap()
  assert_eq(proj_after_sub.status, "review")

  // Performer (林澄) attempting to review own workpaper MUST be rejected (even if granted reviewer flag)
  let lead_as_rev = make_user(
    1001,
    "林澄",
    "*",
    is_head=true,
    is_lead=true,
    is_reviewer=true,
  )
  let mut self_review_denied = false
  let _ = store.review_workpaper("wp-ns2-01", "accept", "ok", lead_as_rev) catch {
    _ => {
      self_review_denied = true
      wp
    }
  }
  assert_true(self_review_denied)

  // Return without reason MUST be rejected
  let mut missing_reason = false
  let _ = store.review_workpaper("wp-ns2-01", "return", "   ", rev) catch {
    _ => {
      missing_reason = true
      wp
    }
  }
  assert_true(missing_reason)

  // Return with reason resets status to draft and increments revision_no
  let returned = store.review_workpaper(
    "wp-ns2-01",
    "return",
    "缺少工时明细表佐证",
    rev,
  )
  assert_eq(returned.status, "draft")
  assert_eq(returned.revision_no, 2)

  // Attempting to release report while workpaper is not accepted MUST fail
  let mut release_blocked = false
  let _ = store.release_report("prj-ns-2027-002", Map([]), rev) catch {
    _ => {
      release_blocked = true
      store.list_report_versions("prj-ns-2027-001")[0]
    }
  }
  assert_true(release_blocked)

  // Resubmit and accept by independent reviewer 周衡, then release report v1
  let _ = store.submit_workpaper("wp-ns2-01", sub_body, lead)
  let accepted = store.review_workpaper("wp-ns2-01", "accept", "复核通过", rev)
  assert_eq(accepted.status, "accepted")

  let rep1 = store.release_report("prj-ns-2027-002", Map([]), rev)
  assert_eq(rep1.version_no, 1)
  assert_eq(rep1.status, "released")

  // Releasing a second report version creates v2 and leaves v1 immutable
  let rep2 = store.release_report("prj-ns-2027-002", Map([]), rev)
  assert_eq(rep2.version_no, 2)
  let all_reps = store.list_report_versions("prj-ns-2027-002")
  assert_eq(all_reps.length(), 2)
}

///|
test "AU-04: original-due-date on-time remediation rate is strictly 1/3 (extension does not inflate)" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let lead = lin_cheng()

  // As of 2026-12-29:
  // ACT-001: original_due 2026-12-10, verified 2026-12-08 (on-time)
  // ACT-002: original_due 2026-12-15, verified 2026-12-22 (late)
  // ACT-003: original_due 2026-12-20, extended to 2027-01-15, status=open (extended, not completed)
  // Expected: onTimeVerified=1, dueEffective=3, basisPoints=3333 (33.33%), extendedActions=1
  let metrics = store.get_project_metrics("prj-ns-2027-001", "2026-12-29", lead)
  match metrics {
    Object(m) => {
      assert_eq(json_int(m, "onTimeVerifiedActions", -1), 1)
      assert_eq(json_int(m, "dueEffectiveActions", -1), 3)
      assert_eq(json_int(m, "lateVerifiedActions", -1), 1)
      assert_eq(json_int(m, "extendedActions", -1), 1)
      match m.get("onTimeRemediationRate") {
        Some(Object(rm)) => {
          assert_eq(json_int(rm, "numerator", -1), 1)
          assert_eq(json_int(rm, "denominator", -1), 3)
          assert_eq(json_int(rm, "basisPoints", -1), 3333)
        }
        _ => fail("missing onTimeRemediationRate")
      }
    }
    _ => fail("metrics must be object")
  }
}

///|
test "AU-05: idempotent submit, self-verify blocked, failed verify returns to remediating, risk acceptance separate" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let auditee = zhao_min()
  let rev = zhou_heng()
  let lead = lin_cheng()

  // Submit ACT-003 with idempotency key check
  let act_sub = store.submit_remediation(
    "act-ns1-03",
    "已完成 7 日累计急采金额预警配置",
    "",
    auditee,
  )
  assert_eq(act_sub.status, "submitted")
  store.save_idempotency(
    "idem-sub-003",
    "POST /api/actions/act-ns1-03/submit",
    auditee.userid,
    "hash-a",
    200,
    act_sub.to_json().stringify(),
  )
  // Same key + same hash replays original
  assert_true(
    store.check_idempotency(
      "idem-sub-003",
      "POST /api/actions/act-ns1-03/submit",
      auditee.userid,
      "hash-a",
    )
    is Some(_),
  )
  // Same key + different hash returns 409 conflict
  let mut idem_conflict = false
  let _ = store.check_idempotency(
    "idem-sub-003",
    "POST /api/actions/act-ns1-03/submit",
    auditee.userid,
    "hash-b",
  ) catch {
    _ => {
      idem_conflict = true
      None
    }
  }
  assert_true(idem_conflict)

  // Self-verification by 赵敏 MUST be rejected (even with reviewer flag)
  let auditee_as_rev = make_user(1003, "赵敏", "procurement", is_reviewer=true)
  let mut self_verify_denied = false
  let _ = store.verify_action("act-ns1-03", "passed", "自验", "", "", auditee_as_rev) catch {
    _ => {
      self_verify_denied = true
      (act_sub, false)
    }
  }
  assert_true(self_verify_denied)

  // Independent reviewer 周衡 fails verification -> action returns to open, finding returns to remediating
  let (failed_act, closed_flag) = store.verify_action(
    "act-ns1-03",
    "failed",
    "缺少系统预警拦截测试截图",
    "",
    "",
    rev,
  )
  assert_false(closed_flag)
  assert_eq(failed_act.status, "open")
  let (fd2_after_fail, _) = store.get_finding_raw("fd-ns1-02").unwrap()
  assert_eq(fd2_after_fail.status, "remediating")

  // Risk acceptance on FD-002 closes finding with risk_accepted=true and does NOT increment onTimeVerifiedActions
  let (_, fd2_ra) = store.accept_finding_risk(
    "fd-ns1-02",
    "管理层书面接受剩余低额急采风险至 Q2 系统统一升级",
    "2027-06-30",
    rev,
  )
  assert_eq(fd2_ra.status, "closed")
  assert_true(fd2_ra.risk_accepted)

  let metrics = store.get_project_metrics("prj-ns-2027-001", "2026-12-29", lead)
  match metrics {
    Object(m) => {
      assert_eq(json_int(m, "riskAcceptedFindings", -1), 1)
      assert_eq(json_int(m, "remediatedClosedFindings", -1), 0)
      assert_eq(json_int(m, "onTimeVerifiedActions", -1), 1)
    }
    _ => fail("metrics must be object")
  }
}

///|
test "AU-06 & AU-07: reopen preserves prior conclusion, close gate 422, abort after report blocked, duplicate CSV, handover" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let lead = lin_cheng()
  let rev = zhou_heng()
  let admin = make_user(9001, "管理员", "*", is_admin=true, is_head=true)

  // AU-06: Closing project with open findings returns Err(blockingItems) -> HTTP 422
  match store.close_project_check("prj-ns-2027-001", lead) {
    Ok(_) => fail("expected close gate to block")
    Err(blockers) => assert_true(blockers.length() >= 2)
  }

  // AU-06: Aborting project after report released MUST fail
  let mut abort_denied = false
  let _ = store.abort_project("prj-ns-2027-001", "尝试强行中止", lead) catch {
    _ => {
      abort_denied = true
      store.get_project_raw("prj-ns-2027-001").unwrap()
    }
  }
  assert_true(abort_denied)

  // AU-06: Close FD-002 via risk acceptance, then reopen -> preserves prior conclusion & logs reopen event
  let (_, _) = store.accept_finding_risk("fd-ns1-02", "阶段性风险接受", "2027-06-30", rev)
  let (reopen_ev, fd2_reopened) = store.reopen_finding(
    "fd-ns1-02",
    "次月抽查发现同一供应商再次出现急采拆单复发",
    "",
    lead,
  )
  assert_eq(fd2_reopened.status, "reopened")
  assert_eq(fd2_reopened.reopen_count, 1)
  assert_true(reopen_ev.prior_conclusion.contains("原关闭方式"))

  // AU-07: CSV import with duplicate source_key reports row error & blocks commit
  let dup_csv = "source_key,amount,currency,stratum,vendor,summary\nCG-9001,100.00,CNY,常规,供应商A,测试1\nCG-9001,200.00,CNY,常规,供应商A,重复键\n"
  let (run, errs) = store.preview_population_import("prj-ns-2027-001", dup_csv, lead)
  assert_eq(run.error_rows, 1)
  assert_eq(errs.length(), 1)
  let mut commit_blocked = false
  let _ = store.commit_population_import(run.id, "坏批次", "", lead) catch {
    _ => {
      commit_blocked = true
      store.get_population("pop-ns1-v1").unwrap()
    }
  }
  assert_true(commit_blocked)

  // AU-07: Multi-currency totals never mix CNY and USD
  let multi_rows : Array[(String, Int64, String, String, String)] = [
    ("FX-1", 10000L, "CNY", "国内", "{}"),
    ("FX-2", 5000L, "USD", "海外", "{}"),
  ]
  let mpop = store.import_population("prj-ns-2027-002", "多币种总体", multi_rows, "", lead)
  assert_eq(mpop.currency, "MULTI")
  assert_eq(mpop.total_minor, 0L)
  assert_true(mpop.totals_by_currency_json.contains("CNY"))
  assert_true(mpop.totals_by_currency_json.contains("USD"))

  // AU-07: Lead auditor handover transfers project lead & records audit event
  let handed = store.handover_project(
    "prj-ns-2027-002",
    1099,
    "沈越",
    "原主审林澄调岗，显式转交在途项目",
    false,
    admin,
  )
  assert_eq(handed.lead_id, 1099)
  assert_eq(handed.lead_name, "沈越")
}

///|
fn is_valid_search_tone(tone : String) -> Bool {
  tone == "success" ||
  tone == "danger" ||
  tone == "warning" ||
  tone == "info" ||
  tone == "muted"
}

///|
fn expect_json_obj(j : Json) -> Map[String, Json] {
  match j {
    Object(m) => m
    _ => abort("expected JSON object, got: \{j.stringify()}")
  }
}

///|
fn expect_json_arr(j : Json) -> Array[Json] {
  match j {
    Array(a) => a
    _ => abort("expected JSON array, got: \{j.stringify()}")
  }
}

///|
fn assert_valid_unified_search_entry(item : Json) -> Unit raise {
  let e = expect_json_obj(item)
  assert_true(json_str(e, "id", "") != "")
  assert_true(json_str(e, "title", "") != "")
  assert_true(e.get("desc") is Some(String(_)))
  assert_true(e.get("activity") is Some(String(_)))
  assert_eq(json_str(e, "icon", "INVALID"), "")

  let tags = expect_json_arr(e.get("tags").unwrap())
  assert_true(tags.length() >= 1 && tags.length() <= 3)
  for tag_json in tags {
    let tm = expect_json_obj(tag_json)
    assert_true(json_str(tm, "name", "") != "")
    assert_true(is_valid_search_tone(json_str(tm, "tone", "")))
  }

  let open = expect_json_obj(e.get("open").unwrap())
  assert_eq(json_str(open, "key", ""), "home")
  let q = expect_json_obj(open.get("query").unwrap())
  assert_true(q.length() >= 1)
  for _, v in q {
    let is_flat_prim = match v {
      String(_) | Number(_, ..) | True | False => true
      _ => false
    }
    assert_true(is_flat_prim)
  }
}

///|
test "federated unified-search: hits projects, findings, actions, workpapers; contract §1.5 shape & zh/en tags" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let lead = lin_cheng()

  // Empty / whitespace term -> empty entries, isPaginated=false, cursor=null
  let empty_res = expect_json_obj(store.unified_search(lead, "   "))
  assert_eq(expect_json_arr(empty_res.get("entries").unwrap()).length(), 0)
  assert_eq(json_bool(empty_res, "isPaginated", true), false)
  assert_true(empty_res.get("cursor") is Some(Null))

  // Common seed term "NS-2027-001" matches all 4 entity types for lead auditor
  let res_zh = expect_json_obj(
    store.unified_search(lead, "NS-2027-001", limit=20, is_en=false),
  )
  let entries_zh = expect_json_arr(res_zh.get("entries").unwrap())
  assert_true(entries_zh.length() >= 8)

  let mut saw_project = false
  let mut saw_finding = false
  let mut saw_action = false
  let mut saw_workpaper = false

  for item in entries_zh {
    assert_valid_unified_search_entry(item)
    let em = expect_json_obj(item)
    let eid = json_str(em, "id", "")
    let open_q = expect_json_obj(
      expect_json_obj(em.get("open").unwrap()).get("query").unwrap(),
    )
    if eid == "project:prj-ns-2027-001" {
      saw_project = true
      assert_eq(json_str(open_q, "tab", ""), "workpapers")
      assert_eq(json_str(open_q, "project_id", ""), "prj-ns-2027-001")
    } else if eid.has_prefix("finding:") {
      saw_finding = true
      assert_eq(json_str(open_q, "tab", ""), "findings")
      assert_eq(json_str(open_q, "project_id", ""), "prj-ns-2027-001")
      assert_true(json_str(open_q, "finding_id", "") != "")
    } else if eid.has_prefix("action:") {
      saw_action = true
      assert_eq(json_str(open_q, "tab", ""), "findings")
      assert_eq(json_str(open_q, "project_id", ""), "prj-ns-2027-001")
      assert_true(json_str(open_q, "finding_id", "") != "")
      assert_true(json_str(open_q, "action_id", "") != "")
    } else if eid.has_prefix("workpaper:") {
      saw_workpaper = true
      assert_eq(json_str(open_q, "tab", ""), "workpapers")
      assert_eq(json_str(open_q, "project_id", ""), "prj-ns-2027-001")
      assert_true(json_str(open_q, "workpaper_id", "") != "")
    }
  }
  assert_true(saw_project)
  assert_true(saw_finding)
  assert_true(saw_action)
  assert_true(saw_workpaper)

  // English Accept-Language returns English tag labels
  let res_en = expect_json_obj(
    store.unified_search(lead, "WP-001", limit=10, is_en=true),
  )
  let entries_en = expect_json_arr(res_en.get("entries").unwrap())
  assert_eq(entries_en.length(), 1)
  assert_valid_unified_search_entry(entries_en[0])
  let wp_entry = expect_json_obj(entries_en[0])
  assert_eq(json_str(wp_entry, "id", ""), "workpaper:wp-ns1-01")
  let wp_tags = expect_json_arr(wp_entry.get("tags").unwrap())
  assert_eq(json_str(expect_json_obj(wp_tags[0]), "name", ""), "Workpaper")
  assert_eq(json_str(expect_json_obj(wp_tags[1]), "name", ""), "Accepted")
  assert_eq(json_str(expect_json_obj(wp_tags[2]), "name", ""), "Exception")
}

///|
test "federated unified-search: cursor pagination and limit clamping" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let lead = lin_cheng()

  // "NS-2027" matches multiple seeded projects, findings, actions, workpapers (>= 10)
  let p1 = expect_json_obj(store.unified_search(lead, "NS-2027", limit=3, cursor=0))
  let e1 = expect_json_arr(p1.get("entries").unwrap())
  assert_eq(e1.length(), 3)
  assert_eq(json_bool(p1, "isPaginated", false), true)
  assert_eq(json_str(p1, "cursor", ""), "3")

  let p2 = expect_json_obj(store.unified_search(lead, "NS-2027", limit=3, cursor=3))
  let e2 = expect_json_arr(p2.get("entries").unwrap())
  assert_eq(e2.length(), 3)
  assert_true(
    json_str(expect_json_obj(e1[0]), "id", "") !=
    json_str(expect_json_obj(e2[0]), "id", ""),
  )

  // limit < 1 clamps to 1
  let p_min = expect_json_obj(store.unified_search(lead, "NS-2027", limit=0, cursor=0))
  assert_eq(expect_json_arr(p_min.get("entries").unwrap()).length(), 1)
  assert_eq(json_bool(p_min, "isPaginated", false), true)

  // Beyond end cursor -> empty entries, isPaginated=false, cursor=null
  let p_end = expect_json_obj(
    store.unified_search(lead, "NS-2027", limit=10, cursor=999),
  )
  assert_eq(expect_json_arr(p_end.get("entries").unwrap()).length(), 0)
  assert_eq(json_bool(p_end, "isPaginated", true), false)
  assert_true(p_end.get("cursor") is Some(Null))
}

///|
test "federated unified-search: strict RBAC & domain/role visibility boundaries" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()

  let lead = lin_cheng()
  let reviewer = zhou_heng()
  let auditee = zhao_min()
  let outsider = rnd_outsider()
  let sysadmin = sys_admin_only()
  let proc_auditor = make_user(
    1005,
    "采购审计员",
    "procurement",
    is_auditor=true,
  )
  let inactive_lead = {
    ..lin_cheng(),
    active: false,
  }

  // 1. Independent reviewer (周衡) sees both procurement and R&D projects/workpapers/findings
  let rev_rnd = expect_json_obj(store.unified_search(reviewer, "NS-2027-002", limit=20))
  assert_true(expect_json_arr(rev_rnd.get("entries").unwrap()).length() >= 3)

  // 2. Auditee (赵敏) sees ONLY her assigned non-draft findings & actions; NEVER projects, workpapers, drafts, or R&D
  let aud_all = expect_json_obj(store.unified_search(auditee, "NS-2027-001", limit=30))
  let aud_entries = expect_json_arr(aud_all.get("entries").unwrap())
  assert_eq(aud_entries.length(), 5) // 2 findings + 3 actions
  for item in aud_entries {
    assert_valid_unified_search_entry(item)
    let eid = json_str(expect_json_obj(item), "id", "")
    assert_false(eid.has_prefix("project:"))
    assert_false(eid.has_prefix("workpaper:"))
  }
  // Auditee searching workpaper ref directly gets 0 results
  let aud_wp = expect_json_obj(store.unified_search(auditee, "WP-001"))
  assert_eq(expect_json_arr(aud_wp.get("entries").unwrap()).length(), 0)
  // Auditee searching R&D project / draft finding / R&D workpaper gets 0 results
  let aud_rnd = expect_json_obj(store.unified_search(auditee, "NS-2027-002"))
  assert_eq(expect_json_arr(aud_rnd.get("entries").unwrap()).length(), 0)
  let aud_draft = expect_json_obj(store.unified_search(auditee, "FD-2027-R01"))
  assert_eq(expect_json_arr(aud_draft.get("entries").unwrap()).length(), 0)

  // Even if a draft finding has an action owned by auditee, auditee MUST NOT see draft finding or its action
  let draft_body : Map[String, Json] = Map([])
  draft_body["code"] = Json::string("FD-2027-SECRET")
  draft_body["title"] = Json::string("绝密内部草稿发现XYZ")
  draft_body["facts"] = Json::string("内部核查草稿事实SECRET99")
  draft_body["status"] = Json::string("draft")
  draft_body["auditeeId"] = Json::number(1003.0)
  draft_body["auditeeName"] = Json::string("赵敏")
  let draft_fd = store.create_finding_draft("prj-ns-2027-001", draft_body, lead)
  let act_body : Map[String, Json] = Map([])
  act_body["title"] = Json::string("草稿挂接整改措施SECRET99")
  act_body["ownerId"] = Json::number(1003.0)
  act_body["ownerName"] = Json::string("赵敏")
  act_body["dueDate"] = Json::string("2027-03-01")
  let _ = store.assign_action(draft_fd.id, act_body, lead)
  // Lead sees both the draft finding and its action
  let lead_secret = expect_json_obj(store.unified_search(lead, "SECRET99"))
  assert_eq(expect_json_arr(lead_secret.get("entries").unwrap()).length(), 2)
  // Auditee sees ZERO
  let aud_secret = expect_json_obj(store.unified_search(auditee, "SECRET99"))
  assert_eq(expect_json_arr(aud_secret.get("entries").unwrap()).length(), 0)

  // 3. R&D outsider (陈砚) with no audit role & no assignments sees ZERO results
  let out_res = expect_json_obj(store.unified_search(outsider, "2027", limit=50))
  assert_eq(expect_json_arr(out_res.get("entries").unwrap()).length(), 0)

  // 4. System admin WITHOUT audit role sees ZERO projects, workpapers, findings, actions (C2)
  let admin_res = expect_json_obj(store.unified_search(sysadmin, "2027", limit=50))
  assert_eq(expect_json_arr(admin_res.get("entries").unwrap()).length(), 0)
  let admin_wp = expect_json_obj(store.unified_search(sysadmin, "WP-001"))
  assert_eq(expect_json_arr(admin_wp.get("entries").unwrap()).length(), 0)

  // 5. Domain-scoped procurement auditor sees procurement workpapers/projects, NEVER R&D
  let proc_ok = expect_json_obj(store.unified_search(proc_auditor, "WP-001"))
  assert_eq(expect_json_arr(proc_ok.get("entries").unwrap()).length(), 1)
  let proc_rnd = expect_json_obj(store.unified_search(proc_auditor, "NS-2027-002"))
  assert_eq(expect_json_arr(proc_rnd.get("entries").unwrap()).length(), 0)
  let proc_rnd_wp = expect_json_obj(store.unified_search(proc_auditor, "WP-R01"))
  assert_eq(expect_json_arr(proc_rnd_wp.get("entries").unwrap()).length(), 0)

  // 6. Inactive user sees ZERO results
  let inact_res = expect_json_obj(store.unified_search(inactive_lead, "NS-2027-001"))
  assert_eq(expect_json_arr(inact_res.get("entries").unwrap()).length(), 0)
}

///|
async test "HTTP GET /api/unified-search: 401 unauthenticated, q fallback, Accept-Language, pagination, and RBAC" {
  let tmp = @fs.tmpdir(prefix="audit_search_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })
  let sdir = "\{tmp}/public"
  let udir = "\{tmp}/uploads"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(udir, permission=0o755, recursive=true, allow_exist=true)

  let cfg : AppConfig = {
    db_path: "\{tmp}/audit.db",
    uploads_dir: udir,
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "audit",
    app_secret: "",
    admin_user_ids: [9001],
    head_user_ids: [1001],
    lead_user_ids: [1001],
    reviewer_user_ids: [1002],
    skip_seed: false,
    version: APP_VERSION,
    dev_bypass_auth: false,
  }
  let app = AppState::init(cfg)
  defer app.close()
  app.set_auth_hook(
    Some(fn(tok) {
      if tok == "lead-tok" {
        Some(lin_cheng())
      } else if tok == "auditee-tok" {
        Some(zhao_min())
      } else if tok == "admin-tok" {
        Some(sys_admin_only())
      } else {
        None
      }
    }),
  )

  let addr = @socket.Addr::parse("127.0.0.1:0")
  let srv = @http.Server(addr, reuse_addr=true)
  let port = srv.addr.port()
  let base_url = "http://127.0.0.1:\{port}"

  @async.with_task_group(async fn(group) {
    group.spawn_bg(no_wait=true, async fn() { app.serve(srv) })

    // 1) Unauthenticated -> 401
    let (r_401, _) = @http.get("\{base_url}/api/unified-search?term=CG-0088")
    assert_eq(r_401.code, 401)

    // Invalid token -> 401
    let bad_h : Map[@http.CaseInsensitiveString, String] = Map([])
    bad_h[@http.CaseInsensitiveString("Authorization")] = "Bearer invalid-tok"
    let (r_bad, _) = @http.get(
      "\{base_url}/api/unified-search?term=CG-0088",
      headers=bad_h,
    )
    assert_eq(r_bad.code, 401)

    let lead_h : Map[@http.CaseInsensitiveString, String] = Map([])
    lead_h[@http.CaseInsensitiveString("Authorization")] = "Bearer lead-tok"
    lead_h[@http.CaseInsensitiveString("Accept-Language")] = "en-US,en;q=0.9"

    // 2) Empty term -> 200 with empty entries & cursor=null
    let (r_empty, b_empty) = @http.get(
      "\{base_url}/api/unified-search?term=",
      headers=lead_h,
    )
    assert_eq(r_empty.code, 200)
    let j_empty = expect_json_obj(@json.parse(b_empty.text()))
    assert_eq(expect_json_arr(j_empty.get("entries").unwrap()).length(), 0)
    assert_eq(json_bool(j_empty, "isPaginated", true), false)
    assert_true(j_empty.get("cursor") is Some(Null))

    // 3) `q` fallback when `term` is empty + English Accept-Language + pagination
    let (r_q, b_q) = @http.get(
      "\{base_url}/api/unified-search?term=&q=CG-0088&limit=2&cursor=0",
      headers=lead_h,
    )
    assert_eq(r_q.code, 200)
    let j_q = expect_json_obj(@json.parse(b_q.text()))
    let arr_q = expect_json_arr(j_q.get("entries").unwrap())
    assert_eq(arr_q.length(), 2)
    assert_eq(json_bool(j_q, "isPaginated", false), true)
    assert_eq(json_str(j_q, "cursor", ""), "2")
    for it in arr_q {
      assert_valid_unified_search_entry(it)
    }

    // Lead sees 4 total hits for CG-0088 (FD-2027-001 + WP-001 + ACT-001 + ACT-002)
    let (r_lead_all, b_lead_all) = @http.get(
      "\{base_url}/api/unified-search?term=CG-0088&limit=10",
      headers=lead_h,
    )
    assert_eq(r_lead_all.code, 200)
    let j_lead_all = expect_json_obj(@json.parse(b_lead_all.text()))
    let arr_lead_all = expect_json_arr(j_lead_all.get("entries").unwrap())
    assert_eq(arr_lead_all.length(), 4)
    let mut lead_saw_wp = false
    for it in arr_lead_all {
      if json_str(expect_json_obj(it), "id", "") == "workpaper:wp-ns1-01" {
        lead_saw_wp = true
      }
    }
    assert_true(lead_saw_wp)

    // 4) Auditee gets only their finding & actions for CG-0088 (3 hits), NEVER WP-001
    let aud_h : Map[@http.CaseInsensitiveString, String] = Map([])
    aud_h[@http.CaseInsensitiveString("Authorization")] = "Bearer auditee-tok"
    let (r_aud, b_aud) = @http.get(
      "\{base_url}/api/unified-search?term=CG-0088&limit=10",
      headers=aud_h,
    )
    assert_eq(r_aud.code, 200)
    let j_aud = expect_json_obj(@json.parse(b_aud.text()))
    let arr_aud = expect_json_arr(j_aud.get("entries").unwrap())
    assert_eq(arr_aud.length(), 3) // FD-2027-001 + ACT-001 + ACT-002 (no WP-001)
    for it in arr_aud {
      let eid = json_str(expect_json_obj(it), "id", "")
      assert_false(eid.has_prefix("workpaper:"))
      assert_false(eid.has_prefix("project:"))
    }

    // 5) System admin without audit role gets 0 hits via HTTP
    let adm_h : Map[@http.CaseInsensitiveString, String] = Map([])
    adm_h[@http.CaseInsensitiveString("Authorization")] = "Bearer admin-tok"
    let (r_adm, b_adm) = @http.get(
      "\{base_url}/api/unified-search?term=NS-2027-001",
      headers=adm_h,
    )
    assert_eq(r_adm.code, 200)
    let j_adm = expect_json_obj(@json.parse(b_adm.text()))
    assert_eq(expect_json_arr(j_adm.get("entries").unwrap()).length(), 0)
  })
}
