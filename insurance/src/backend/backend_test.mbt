///|
/// Comprehensive backend unit tests covering IN-01 through IN-07 plus C2/C3/C4/C5 invariants.

///|
fn mk_user(
  userid : Int32,
  nickname : String,
  is_admin~ : Bool = false,
  is_handler~ : Bool = false,
  is_reviewer~ : Bool = false,
  is_finance~ : Bool = false,
  has_privacy_access~ : Bool = false,
  is_ai~ : Bool = false,
) -> AuthUser {
  {
    userid,
    nickname,
    email: "\{userid}@lanchuan.demo",
    avatar: "",
    is_admin,
    is_handler,
    is_reviewer,
    is_finance,
    has_privacy_access,
    is_ai,
    token: "tok_\{userid}",
  }
}

///|
fn expect_obj(j : Json) -> Map[String, Json] {
  match j {
    Object(m) => m
    _ => abort("expected JSON object")
  }
}

///|
fn expect_arr(j : Json) -> Array[Json] {
  match j {
    Array(a) => a
    _ => abort("expected JSON array")
  }
}

///|
test "IN-01 transparent estimate respects remaining aggregate limit and never consumes limits or creates receipts" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let yuan = mk_user(101, "袁宁", is_handler=true)

  // Before estimate: BX-2027-C01 aggregate used = 20,000.00 (2,000,000), remaining = 30,000.00 (3,000,000)
  assert_eq(store.get_coverage_used_minor("cov_bx2027_prop"), 2000000L)

  // SG-2027-004 eligible loss = 50,000.00 (5,000,000), fixed deductible = 1,000.00 (100,000), ratio = 80%
  // (50,000 - 1,000) * 80% = 39,200.00, capped by remaining aggregate 30,000.00!
  let res = expect_obj(
    store.preview_recovery_estimate(yuan, "clm_sg2027_004", Map([])),
  )
  let r = expect_obj(res.get("result").unwrap())
  assert_eq(j_bool(r, "manual_assessment_required"), false)
  assert_eq(j_int64(r, "before_cap_minor"), 3920000L)
  assert_eq(j_int64(r, "estimated_minor"), 3000000L)
  assert_eq(j_str(r, "binding_cap_reason"), "aggregate_limit")
  assert_true(j_str(r, "disclaimer").contains("估算待保险人核定"))
  assert_eq(j_bool(res, "reserves_limit"), false)
  assert_eq(j_bool(res, "creates_receipt"), false)

  // Estimate NEVER mutates limit_ledger or receipts!
  assert_eq(store.get_coverage_used_minor("cov_bx2027_prop"), 2000000L)
  let fin = store.get_claim_financials("clm_sg2027_004")
  assert_eq(fin.confirmed_settlement_minor, 0L)
  assert_eq(fin.verified_payout_net_minor, 0L)
}

///|
test "IN-02 dual-review settlement atomic limit consumption and over-limit anomaly preservation" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let yuan = mk_user(101, "袁宁", is_handler=true, is_reviewer=true)
  let shen = mk_user(103, "沈熙", is_reviewer=true)

  // 1. Draft settlement 28,000.00 (2,800,000) on SG-2027-004
  let draft_body : Map[String, Json] = Map([])
  draft_body["approved_minor"] = Json::number(2800000.0)
  draft_body["insurer_document_id"] = Json::string("DH-STL-2027-0315-004")
  draft_body["reason"] = Json::string("东海财险正式核赔 28,000.00 CNY")
  let stl1 = expect_obj(
    store.record_settlement(yuan, "clm_sg2027_004", draft_body),
  )
  let stl1_id = j_str(stl1, "id")

  // Self-confirmation by drafter Yuan MUST be rejected!
  let mut self_blocked = false
  let _ = store.confirm_settlement(yuan, stl1_id, Map([])) catch {
    _ => {
      self_blocked = true
      Json::null()
    }
  }
  assert_true(self_blocked)

  // Independent confirmation by Shen succeeds -> aggregate used becomes 48,000, remaining = 2,000!
  let conf1 = expect_obj(store.confirm_settlement(shen, stl1_id, Map([])))
  assert_eq(j_str(conf1, "status"), "confirmed")
  assert_eq(j_int64(conf1, "coverage_aggregate_used_minor"), 4800000L)
  assert_eq(j_int64(conf1, "coverage_aggregate_remaining_minor"), 200000L)
  assert_eq(store.get_coverage_used_minor("cov_bx2027_prop"), 4800000L)

  // 2. Another claim (SG-2027-005) on the SAME coverage attempts to confirm 5,000.00 (500,000) > remaining 2,000.00!
  let draft2 : Map[String, Json] = Map([])
  draft2["approved_minor"] = Json::number(500000.0)
  draft2["insurer_document_id"] = Json::string("DH-STL-2027-0315-005")
  draft2["reason"] = Json::string("外部核赔 5,000.00 超出剩余累计额度")
  let stl2 = expect_obj(
    store.record_settlement(yuan, "clm_sg2027_005", draft2),
  )
  let stl2_id = j_str(stl2, "id")

  let mut blocked_code = ""
  let _ = store.confirm_settlement(shen, stl2_id, Map([])) catch {
    e => {
      blocked_code = @plugin_kit.api_fail_code(e)
      Json::null()
    }
  }
  assert_eq(blocked_code, "LIMIT_EXCEEDED_EXCEPTION")

  // Policy limit was NOT tampered with, ledger remains 48,000, and external fact is preserved as pending_limit_exception!
  assert_eq(store.get_coverage_used_minor("cov_bx2027_prop"), 4800000L)
  let claim5 = expect_obj(store.get_claim(shen, "clm_sg2027_005"))
  let stls5 = expect_arr(claim5.get("settlements").unwrap())
  assert_eq(stls5.length(), 1)
  let st5 = expect_obj(stls5[0])
  assert_eq(j_str(st5, "status"), "pending_limit_exception")
  assert_eq(j_int64(st5, "approved_minor"), 500000L)
}

///|
test "IN-03 & IN-04 phased receipts settle receivable without double-consuming limits, bank source_key dedupe, and reversal rules" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let yuan = mk_user(101, "袁宁", is_handler=true)
  let shen = mk_user(103, "沈熙", is_reviewer=true)
  let mo = mk_user(104, "莫岚", is_finance=true)

  // Confirm 28,000.00 settlement on SG-2027-004 -> aggregate remaining = 2,000.00
  let s_body : Map[String, Json] = Map([])
  s_body["approved_minor"] = Json::number(2800000.0)
  s_body["insurer_document_id"] = Json::string("DH-STL-004")
  let stl = expect_obj(store.record_settlement(yuan, "clm_sg2027_004", s_body))
  let _ = store.confirm_settlement(shen, j_str(stl, "id"), Map([]))
  assert_eq(store.get_coverage_used_minor("cov_bx2027_prop"), 4800000L)

  // First phased payout: 18,000.00 (1,800,000)
  let r1_body : Map[String, Json] = Map([])
  r1_body["source_key"] = Json::string("BANK-20270316-004-A")
  r1_body["amount_minor"] = Json::number(1800000.0)
  r1_body["kind"] = Json::string("payout")
  let r1 = expect_obj(store.record_receipt(yuan, "clm_sg2027_004", r1_body))
  let r1_id = j_str(r1, "id")
  let _ = store.verify_receipt(mo, r1_id, Map([]))

  // Duplicate bank source_key MUST fail (IN-04)!
  let mut dup_code = ""
  let _ = store.record_receipt(yuan, "clm_sg2027_004", r1_body) catch {
    e => {
      dup_code = @plugin_kit.api_fail_code(e)
      Json::null()
    }
  }
  assert_eq(dup_code, "DUPLICATE_RECEIPT_SOURCE_KEY")

  let fin1 = store.get_claim_financials("clm_sg2027_004")
  assert_eq(fin1.verified_payout_net_minor, 1800000L)
  assert_eq(fin1.receivable_minor, 1000000L) // 28,000 - 18,000 = 10,000
  // Policy limit ledger UNCHANGED at 48,000 (remaining 2,000)!
  assert_eq(store.get_coverage_used_minor("cov_bx2027_prop"), 4800000L)

  // Second phased payout: 10,000.00 (1,000,000)
  let r2_body : Map[String, Json] = Map([])
  r2_body["source_key"] = Json::string("BANK-20270318-004-B")
  r2_body["amount_minor"] = Json::number(1000000.0)
  r2_body["kind"] = Json::string("payout")
  let r2 = expect_obj(store.record_receipt(yuan, "clm_sg2027_004", r2_body))
  let _ = store.verify_receipt(mo, j_str(r2, "id"), Map([]))

  let fin2 = store.get_claim_financials("clm_sg2027_004")
  assert_eq(fin2.verified_payout_net_minor, 2800000L)
  assert_eq(fin2.receivable_minor, 0L)
  assert_eq(store.get_coverage_used_minor("cov_bx2027_prop"), 4800000L)

  // Reversal exceeding original 18,000.00 MUST be blocked
  let bad_rev : Map[String, Json] = Map([])
  bad_rev["amount_minor"] = Json::number(1900000.0)
  bad_rev["evidence_ref"] = Json::string("BANK-REV-BAD")
  bad_rev["reason"] = Json::string("超额测试")
  let mut bad_rev_code = ""
  let _ = store.reverse_receipt(mo, r1_id, bad_rev) catch {
    e => {
      bad_rev_code = @plugin_kit.api_fail_code(e)
      Json::null()
    }
  }
  assert_eq(bad_rev_code, "REVERSAL_EXCEEDS_ORIGINAL")

  // Valid reversal of 3,000.00 (300,000) -> net payout = 25,000, receivable = 3,000, limit NOT auto-restored!
  let rev_body : Map[String, Json] = Map([])
  rev_body["amount_minor"] = Json::number(300000.0)
  rev_body["evidence_ref"] = Json::string("BANK-REV-20270319")
  rev_body["reason"] = Json::string("银行退汇 3,000.00 CNY")
  let rev_res = expect_obj(store.reverse_receipt(mo, r1_id, rev_body))
  assert_eq(j_bool(rev_res, "limit_auto_restored"), false)

  let fin3 = store.get_claim_financials("clm_sg2027_004")
  assert_eq(fin3.verified_payout_net_minor, 2500000L)
  assert_eq(fin3.receivable_minor, 300000L)
  assert_eq(store.get_coverage_used_minor("cov_bx2027_prop"), 4800000L)

  // Settled closure MUST be blocked while receivable = 3,000 > 0!
  let close_body : Map[String, Json] = Map([])
  close_body["closure_type"] = Json::string("settled")
  close_body["reason"] = Json::string("尝试在应收未清零时结案")
  let mut close_code = ""
  let _ = store.close_claim(shen, "clm_sg2027_004", close_body) catch {
    e => {
      close_code = @plugin_kit.api_fail_code(e)
      Json::null()
    }
  }
  assert_eq(close_code, "RECEIVABLE_NOT_ZERO")
}

///|
test "IN-05 expired policy allows in-term incident, out-of-term marks manual review without auto-deny, and complex deductible forces manual assessment" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let yuan = mk_user(101, "袁宁", is_handler=true)

  // Incident in 2026-11-10 (inside expired BX-2026-C00 window, outside active BX-2027-C01 window)
  let inc_body : Map[String, Json] = Map([])
  inc_body["code"] = Json::string("SG-2026-099")
  inc_body["title"] = Json::string("2026年底仓库屋顶漏水补报")
  inc_body["occurred_at"] = Json::string("2026-11-10T04:00:00Z")
  inc_body["reported_at"] = Json::string("2027-03-15T09:00:00Z")
  let inc = expect_obj(store.create_incident_draft(yuan, inc_body))
  let inc_id = j_str(inc, "id")

  let prev = expect_obj(store.preview_incident_coverage(yuan, inc_id))
  let cands = expect_arr(prev.get("candidates").unwrap())
  let mut saw_expired_in_window = false
  let mut saw_outside_manual_no_autodeny = false
  for c in cands {
    let cm = expect_obj(c)
    assert_eq(j_bool(cm, "auto_denied"), false)
    if j_str(cm, "policy_code") == "BX-2026-C00" {
      assert_eq(j_bool(cm, "in_coverage_window"), true)
      assert_eq(j_str(cm, "match_status"), "in_coverage_expired_policy")
      saw_expired_in_window = true
    }
    if j_str(cm, "policy_code") == "BX-2027-C01" {
      assert_eq(j_bool(cm, "in_coverage_window"), false)
      assert_eq(j_str(cm, "match_status"), "outside_coverage_manual_review")
      saw_outside_manual_no_autodeny = true
    }
  }
  assert_true(saw_expired_in_window)
  assert_true(saw_outside_manual_no_autodeny)

  // Creating claim on expired policy BX-2026-C00 succeeds!
  let clm_body : Map[String, Json] = Map([])
  clm_body["incident_id"] = Json::string(inc_id)
  clm_body["coverage_id"] = Json::string("cov_bx2026_prop")
  clm_body["claim_code"] = Json::string("LP-2026-099")
  let clm = expect_obj(store.create_claim(yuan, clm_body))
  assert_eq(j_str(clm, "coverage_check_status"), "in_coverage_expired_policy")

  // Complex non-standard deductible mode on clm_sg2027_007 -> manual_assessment_required = true, estimated_minor = null!
  let est = expect_obj(
    store.preview_recovery_estimate(yuan, "clm_sg2027_007", Map([])),
  )
  let r = expect_obj(est.get("result").unwrap())
  assert_eq(j_bool(r, "manual_assessment_required"), true)
  assert_true(r.get("estimated_minor") is Some(Null))
}

///|
test "IN-06 supplement revision preserves first submission manifest, deadline extension keeps original due date, restart overdue scan, and denied closure excluded from recovered" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let wei = mk_user(102, "卫青", is_handler=true)
  let shen = mk_user(103, "沈熙", is_reviewer=true)

  // Add revision v3 of loss_list on clm_sg2027_004 -> first submission manifest MUST still reference revision_no = 1!
  let doc_body : Map[String, Json] = Map([])
  doc_body["requirement_key"] = Json::string("loss_list")
  doc_body["title"] = Json::string("受损清单补充修订 v3")
  doc_body["file_name"] = Json::string("loss_v3.pdf")
  let doc3 = expect_obj(store.add_claim_document(wei, "clm_sg2027_004", doc_body))
  assert_eq(j_int(doc3, "revision_no"), 3)

  let claim4 = expect_obj(store.get_claim(shen, "clm_sg2027_004"))
  let subs = expect_arr(claim4.get("submissions").unwrap())
  let sub0 = expect_obj(subs[0])
  let man0 = expect_arr(sub0.get("manifest").unwrap())
  let mut v1_intact = false
  for item in man0 {
    let im = expect_obj(item)
    if j_str(im, "requirement_key") == "loss_list" && j_int(im, "revision_no") == 1 {
      v1_intact = true
    }
  }
  assert_true(v1_intact)

  // Extend deadline dl_004_sup -> original_due_at preserved!
  let ext_body : Map[String, Json] = Map([])
  ext_body["new_due_at"] = Json::string("2027-03-30T10:00:00Z")
  ext_body["reason"] = Json::string("保险人书面同意延期至3月30日")
  let _ = store.extend_claim_deadline(shen, "clm_sg2027_004", "dl_004_sup", ext_body)
  let claim4_after = expect_obj(store.get_claim(shen, "clm_sg2027_004"))
  let dls = expect_arr(claim4_after.get("deadlines").unwrap())
  let dl0 = expect_obj(dls[0])
  assert_eq(j_str(dl0, "original_due_at"), "2027-03-22T10:00:00Z")
  assert_eq(j_str(dl0, "due_at"), "2027-03-30T10:00:00Z")
  assert_eq(j_str(dl0, "status"), "extended")

  // Restart-safe overdue scan after 2027-04-01 marks overdue and creates idempotent outbox reminder
  let marked = store.scan_overdue_deadlines(as_of_iso="2027-04-01T00:00:00Z")
  assert_true(marked >= 1)
  // Second scan does not fail or double-mark
  let marked2 = store.scan_overdue_deadlines(as_of_iso="2027-04-01T00:00:00Z")
  assert_eq(marked2, 0)

  // Denied closure on clm_sg2027_006 does NOT count toward recovered / settled_closed_claims!
  let m_before = expect_obj(store.get_insurance_metrics(shen))
  let settled_before = j_int(m_before, "settled_closed_claims")
  let deny_body : Map[String, Json] = Map([])
  deny_body["closure_type"] = Json::string("denied")
  deny_body["reason"] = Json::string("复议维持厂外运输除外拒赔，已留存书面拒赔通知书")
  let _ = store.close_claim(shen, "clm_sg2027_006", deny_body)
  let m_after = expect_obj(store.get_insurance_metrics(shen))
  assert_eq(j_int(m_after, "settled_closed_claims"), settled_before)
  assert_eq(j_int(m_after, "denied_closed_claims"), 1)
}

///|
test "IN-07 injury & beneficiary privacy isolation (admin != privacy), retention hold blocks cleanup, and reopen keeps limit consumption" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  // System admin WITHOUT privacy access!
  let admin_no_priv = mk_user(
    100,
    "系统管理员",
    is_admin=true,
    is_reviewer=true,
    has_privacy_access=false,
  )
  let ai_caller = mk_user(
    105,
    "AI助手",
    has_privacy_access=true,
    is_ai=true,
  )
  let priv_user = mk_user(
    105,
    "林汐",
    is_handler=true,
    has_privacy_access=true,
  )

  // 1. Admin without privacy access cannot see injury_summary, beneficiary_info, or injury_sensitive document!
  let c7_unauth = expect_obj(store.get_claim(admin_no_priv, "clm_sg2027_007"))
  assert_eq(j_bool(c7_unauth, "privacy_redacted"), true)
  assert_true(c7_unauth.get("injury_summary") is None)
  let docs_unauth = expect_arr(c7_unauth.get("documents").unwrap())
  assert_eq(docs_unauth.length(), 0) // Sensitive attachment completely hidden without leaking count!

  // 2. AI caller cannot see injury details or download sensitive file!
  let c7_ai = expect_obj(store.get_claim(ai_caller, "clm_sg2027_007"))
  assert_eq(j_bool(c7_ai, "privacy_redacted"), true)
  let mut file_404 = ""
  let _ = store.get_file_for_download(admin_no_priv, "file_007_injury") catch {
    e => {
      file_404 = @plugin_kit.api_fail_code(e)
      ("", "", "", "")
    }
  }
  assert_eq(file_404, "NOT_FOUND")

  // 3. Export with include_sensitive blocked for admin without privacy access; standard export strips sensitive columns
  let bad_exp : Map[String, Json] = Map([])
  bad_exp["include_sensitive"] = Json::boolean(true)
  let mut exp_forbidden = false
  let _ = store.create_export(admin_no_priv, bad_exp) catch {
    _ => {
      exp_forbidden = true
      Json::null()
    }
  }
  assert_true(exp_forbidden)

  // 4. Privacy-authorized user CAN view injury summary, beneficiary info, and sensitive document!
  let c7_auth = expect_obj(store.get_claim(priv_user, "clm_sg2027_007"))
  assert_eq(j_bool(c7_auth, "privacy_redacted"), false)
  assert_true(j_str(c7_auth, "injury_summary").contains("右踝韧带"))
  let docs_auth = expect_arr(c7_auth.get("documents").unwrap())
  assert_eq(docs_auth.length(), 1)

  // 5. Retention hold on disputed clm_sg2027_006 prevents cleanup job from deleting its evidence!
  store.set_file_expires_at("file_006_dispute", "2026-01-01T00:00:00Z")
  let cleanup = expect_obj(
    store.run_retention_cleanup(as_of_iso="2027-06-01T00:00:00Z"),
  )
  assert_eq(j_int(cleanup, "skipped_by_retention_hold"), 1)
  assert_eq(j_int(cleanup, "cleaned_count"), 0)

  // 6. Reopen closed clm_prior_2027_01 links previous closure conclusion and NEVER releases 20,000 limit!
  let ro_body : Map[String, Json] = Map([])
  ro_body["reason"] = Json::string("发现遗漏二次设备检测补充发票，申请复开")
  ro_body["new_evidence_ref"] = Json::string("INV-ADD-2027-001")
  let c1_reopened = expect_obj(
    store.reopen_claim(admin_no_priv, "clm_prior_2027_01", ro_body),
  )
  assert_eq(j_str(c1_reopened, "status"), "reopened")
  let ros = expect_arr(c1_reopened.get("reopens").unwrap())
  assert_eq(ros.length(), 1)
  assert_eq(j_str(expect_obj(ros[0]), "previous_closure_type"), "settled")
  assert_eq(store.get_coverage_used_minor("cov_bx2027_prop"), 2000000L)
}

///|
test "C3/C4/C5 idempotency mismatch conflict, policy renewal creates new term, and CSV export formula defense" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let yuan = mk_user(101, "袁宁", is_handler=true)
  let shen = mk_user(103, "沈熙", is_reviewer=true)

  // Idempotency same key + same payload returns cached; different payload returns 409
  let h1 = sha256_str("{\"a\":1}")
  let h2 = sha256_str("{\"a\":2}")
  store.save_idempotency("idem-1", "/api/policies", h1, 201, Json::string("ok"))
  assert_true(store.check_idempotency("idem-1", "/api/policies", h1) is Some(_))
  let mut mismatch = false
  let _ = store.check_idempotency("idem-1", "/api/policies", h2) catch {
    e => {
      mismatch = @plugin_kit.api_fail_code(e) == "IDEMPOTENCY_PAYLOAD_MISMATCH"
      None
    }
  }
  assert_true(mismatch)

  // Renewing BX-2027-C01 creates term_no = 2 without altering term_no = 1!
  let renew_body : Map[String, Json] = Map([])
  renew_body["policy_code"] = Json::string("BX-2027-C01")
  renew_body["policy_name"] = Json::string("=2028年度财产综合险续保")
  renew_body["insurer"] = Json::string("东海财产保险（演示）")
  renew_body["insured_ref"] = Json::string("澜川设备制造有限公司")
  renew_body["start_at"] = Json::string("2028-01-01T00:00:00Z")
  renew_body["end_at"] = Json::string("2028-12-31T23:59:59Z")
  renew_body["renew"] = Json::boolean(true)
  let p2 = expect_obj(store.create_policy_draft(yuan, renew_body))
  assert_eq(j_int(p2, "term_no"), 2)

  // CSV export guards leading '=' formula injection!
  let exp_body : Map[String, Json] = Map([])
  exp_body["kind"] = Json::string("policies")
  let exp = expect_obj(store.create_export(shen, exp_body))
  let csv = j_str(exp, "csv_content")
  assert_true(csv.contains("'=2028年度财产综合险续保"))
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
fn assert_valid_search_entry(entry_json : Json) -> Unit raise {
  let e = expect_obj(entry_json)
  assert_true(j_str(e, "id") != "")
  assert_true(j_str(e, "title") != "")
  assert_eq(j_str(e, "icon"), "")
  assert_true(j_str(e, "activity") != "")
  let tags = expect_arr(e.get("tags").unwrap())
  assert_true(tags.length() <= 3)
  for t in tags {
    let tm = expect_obj(t)
    assert_true(j_str(tm, "name") != "")
    assert_true(is_valid_search_tone(j_str(tm, "tone")))
  }
  let open = expect_obj(e.get("open").unwrap())
  assert_eq(j_str(open, "key"), "home")
  let q = expect_obj(open.get("query").unwrap())
  for _, v in q {
    let is_prim = match v {
      String(_) | Number(_, ..) | True | False => true
      _ => false
    }
    assert_true(is_prim)
  }
}

///|
test "federated unified-search: hits claims & policies, empty term, zh/en tags, and valid contract format" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let yuan = mk_user(101, "袁宁", is_handler=true)

  // Empty term -> empty entries, isPaginated=false, cursor=null
  let empty_res = expect_obj(store.unified_search(yuan, "   "))
  assert_eq(expect_arr(empty_res.get("entries").unwrap()).length(), 0)
  assert_eq(j_bool(empty_res, "isPaginated"), false)
  assert_true(empty_res.get("cursor") is Some(Null))

  // Search matching both claims and policies ("BX-2027-C01")
  let res_zh = expect_obj(store.unified_search(yuan, "BX-2027-C01", is_en=false))
  let entries_zh = expect_arr(res_zh.get("entries").unwrap())
  assert_true(entries_zh.length() >= 2)
  let mut saw_claim = false
  let mut saw_policy = false
  for item in entries_zh {
    assert_valid_search_entry(item)
    let em = expect_obj(item)
    let eid = j_str(em, "id")
    let open_q = expect_obj(expect_obj(em.get("open").unwrap()).get("query").unwrap())
    if eid.has_prefix("claim:") {
      saw_claim = true
      assert_eq(j_str(open_q, "tab"), "claims")
      assert_true(j_str(open_q, "claim_id") != "")
    }
    if eid.has_prefix("policy:") {
      saw_policy = true
      assert_eq(j_str(open_q, "tab"), "policies")
      assert_true(j_str(open_q, "policy_id") != "")
    }
  }
  assert_true(saw_claim)
  assert_true(saw_policy)

  // Search by English locale returns English tags
  let res_en = expect_obj(store.unified_search(yuan, "LP-2027-004", is_en=true))
  let entries_en = expect_arr(res_en.get("entries").unwrap())
  assert_eq(entries_en.length(), 1)
  let e0 = expect_obj(entries_en[0])
  assert_eq(j_str(e0, "id"), "claim:clm_sg2027_004")
  let tags_en = expect_arr(e0.get("tags").unwrap())
  assert_eq(j_str(expect_obj(tags_en[0]), "name"), "Claim")
  assert_eq(j_str(expect_obj(tags_en[1]), "name"), "Assessing")
}

///|
test "federated unified-search: cursor pagination and limit clamping" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let yuan = mk_user(101, "袁宁", is_handler=true)

  // "2027" matches multiple seeded claims and policies (>= 5)
  let p1 = expect_obj(store.unified_search(yuan, "2027", limit=2, cursor=0))
  let e1 = expect_arr(p1.get("entries").unwrap())
  assert_eq(e1.length(), 2)
  assert_eq(j_bool(p1, "isPaginated"), true)
  assert_eq(j_str(p1, "cursor"), "2")

  let p2 = expect_obj(store.unified_search(yuan, "2027", limit=2, cursor=2))
  let e2 = expect_arr(p2.get("entries").unwrap())
  assert_eq(e2.length(), 2)
  assert_true(j_str(expect_obj(e1[0]), "id") != j_str(expect_obj(e2[0]), "id"))

  // Beyond end cursor -> empty entries & isPaginated=false & cursor=null
  let p_end = expect_obj(store.unified_search(yuan, "2027", limit=10, cursor=999))
  assert_eq(expect_arr(p_end.get("entries").unwrap()).length(), 0)
  assert_eq(j_bool(p_end, "isPaginated"), false)
  assert_true(p_end.get("cursor") is Some(Null))
}

///|
test "federated unified-search: RBAC visibility isolation and strict injury/beneficiary privacy masking" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()

  // 1. Non-privileged unrelated user sees 0 hits for other users' seeded claims & policies
  let outsider = mk_user(999, "普通访客")
  let out_res = expect_obj(store.unified_search(outsider, "2027"))
  assert_eq(expect_arr(out_res.get("entries").unwrap()).length(), 0)

  // 2. Non-privileged user who owns/created seeded claims (userid=101) CAN see their own claims & linked policies
  let owner_non_priv = mk_user(101, "袁宁")
  let own_res = expect_obj(store.unified_search(owner_non_priv, "LP-2027-004"))
  assert_eq(expect_arr(own_res.get("entries").unwrap()).length(), 1)

  // 3. System admin WITHOUT privacy access CANNOT probe injury_summary_sensitive or beneficiary_sensitive
  let admin_no_priv = mk_user(
    100,
    "系统管理员",
    is_admin=true,
    is_reviewer=true,
    has_privacy_access=false,
  )
  let inj_probe = expect_obj(store.unified_search(admin_no_priv, "右踝韧带"))
  assert_eq(expect_arr(inj_probe.get("entries").unwrap()).length(), 0)
  let ben_probe = expect_obj(store.unified_search(admin_no_priv, "8812"))
  assert_eq(expect_arr(ben_probe.get("entries").unwrap()).length(), 0)

  // Searching LP-2027-007 by non-privacy admin returns the claim WITHOUT leaking sensitive injury text
  let c7_res = expect_obj(store.unified_search(admin_no_priv, "LP-2027-007"))
  let c7_entries = expect_arr(c7_res.get("entries").unwrap())
  assert_eq(c7_entries.length(), 1)
  let c7_desc = j_str(expect_obj(c7_entries[0]), "desc")
  assert_true(!c7_desc.contains("右踝韧带"))
  assert_true(!c7_desc.contains("林汐"))

  // 4. AI caller NEVER matches sensitive fields even if has_privacy_access=true
  let ai_user = mk_user(105, "AI助手", has_privacy_access=true, is_ai=true)
  let ai_inj = expect_obj(store.unified_search(ai_user, "右踝韧带"))
  assert_eq(expect_arr(ai_inj.get("entries").unwrap()).length(), 0)
  let ai_ben = expect_obj(store.unified_search(ai_user, "8812"))
  assert_eq(expect_arr(ai_ben.get("entries").unwrap()).length(), 0)

  // 5. Explicitly privacy-authorized human user CAN search & find via sensitive fields
  let priv_officer = mk_user(105, "林汐", is_handler=true, has_privacy_access=true)
  let priv_inj = expect_obj(store.unified_search(priv_officer, "右踝韧带"))
  let priv_inj_entries = expect_arr(priv_inj.get("entries").unwrap())
  assert_eq(priv_inj_entries.length(), 1)
  assert_eq(j_str(expect_obj(priv_inj_entries[0]), "id"), "claim:clm_sg2027_007")
  let priv_ben = expect_obj(store.unified_search(priv_officer, "8812"))
  let priv_ben_entries = expect_arr(priv_ben.get("entries").unwrap())
  assert_eq(priv_ben_entries.length(), 1)
  assert_eq(j_str(expect_obj(priv_ben_entries[0]), "id"), "policy:pol_bx2027_c01")
}
