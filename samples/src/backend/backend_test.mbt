///|
/// Comprehensive backend unit test suite covering SA-01 ~ SA-07, C3 idempotency/409,
/// C5 AI guardrails, and C7 public confirmation security & replay invariants.
fn make_actor(
  userid : Int32,
  nickname : String,
  is_admin~ : Bool = false,
  is_sales~ : Bool = false,
  is_engineer~ : Bool = false,
  is_custodian~ : Bool = false,
  is_approver~ : Bool = false,
  can_view_address~ : Bool = false,
  is_ai~ : Bool = false,
) -> @samples_server.AuthUser {
  {
    userid,
    nickname,
    email: "u\{userid}@ningzhou-demo.invalid",
    avatar: "",
    is_admin,
    is_sales,
    is_engineer,
    is_custodian,
    is_approver,
    can_view_address,
    is_ai,
    token: "tok_\{userid}",
  }
}

///|
fn j_get_str(j : Json, key : String) -> String {
  match j {
    Object(m) =>
      match m.get(key) {
        Some(String(s)) => s
        _ => ""
      }
    _ => ""
  }
}

///|
fn j_get_int(j : Json, key : String) -> Int32 {
  match j {
    Object(m) =>
      match m.get(key) {
        Some(Number(n, ..)) => n.to_int()
        _ => 0
      }
    _ => 0
  }
}

///|
fn j_get_bool(j : Json, key : String) -> Bool {
  match j {
    Object(m) =>
      match m.get(key) {
        Some(True) => true
        _ => false
      }
    _ => false
  }
}

///|
fn j_get_obj(j : Json, key : String) -> Json {
  match j {
    Object(m) => m.get(key).unwrap_or(Json::object(Map([])))
    _ => Json::object(Map([]))
  }
}

///|
test "SA-01: Version A confirmation cannot approve B, conditional acceptance cannot seal golden, modifying B requires Rev C" {
  let store = @samples_server.Store::open(":memory:")
  defer store.close()
  let liangqing = make_actor(1001, "梁晴", is_sales=true, can_view_address=true)
  let taoye = make_actor(1002, "陶野", is_engineer=true)
  let luojie = make_actor(1003, "罗洁", is_custodian=true)

  // 1) Seed data has Rev A (conditional conf_021_a) and Rev B (unconditional conf_021_b)
  // Attempt to seal SP024-A-01 (spec_024_a) using conf_021_b (spec_021_b) -> MUST FAIL (spec version mismatch)
  let cross_ver_failed = try {
    let _ = store.seal_golden_sample(
      Map([
        ("unit_id", Json::string("unit_sp024_a01")),
        ("confirmation_id", Json::string("conf_021_b")),
        ("seal_no", Json::string("GS-CROSS-FAIL")),
      ]),
      luojie,
    )
    false
  } catch {
    @plugin_kit.Conflict(code, _) => code == "SPEC_VERSION_MISMATCH"
    _ => false
  }
  assert_true(cross_ver_failed)

  // 2) Record conditional acceptance on spec_024_a -> MUST NOT qualify for golden seal!
  let cond_conf = store.record_sample_customer_feedback(
    "spec_024_a",
    Map([
      ("result", Json::string("accepted_with_conditions")),
      ("conditions", Json::string("盖子卡扣需微调阻力")),
      ("comments", Json::string("雾蓝色满意")),
      ("evidence_ref", Json::string("MAIL-XG-20270319")),
      ("confirmed_by", Json::string("周明宇")),
    ]),
    liangqing,
  )
  assert_eq(j_get_bool(cond_conf, "eligible_for_golden_seal"), false)
  let cond_conf_id = j_get_str(cond_conf, "id")

  let cond_seal_failed = try {
    let _ = store.seal_golden_sample(
      Map([
        ("unit_id", Json::string("unit_sp024_a01")),
        ("confirmation_id", Json::string(cond_conf_id)),
        ("seal_no", Json::string("GS-COND-FAIL")),
      ]),
      luojie,
    )
    false
  } catch {
    @plugin_kit.Conflict(code, _) => code == "UNCONDITIONAL_CONFIRMATION_REQUIRED"
    _ => false
  }
  assert_true(cond_seal_failed)

  // 3) Modifying frozen Rev B on SP-2027-021 cannot mutate Rev B; must create Rev C + freeze + re-confirm,
  // while Rev A & Rev B confirmations remain fully traceable!
  let re_approve_b_failed = try {
    let _ = store.approve_sample_spec("spec_021_b", Map([]), taoye)
    false
  } catch {
    @plugin_kit.Conflict(code, _) => code == "ALREADY_FROZEN"
    _ => false
  }
  assert_true(re_approve_b_failed)

  let rev_c = store.create_spec_revision(
    "req_sp2027_021",
    Map([
      ("dimensions", Json::string("30×20×16cm")),
      ("material", Json::string("600D牛津布 + 2.8mm加厚灰板")),
      ("color", Json::string("松绿色")),
      ("tolerance", Json::string("±1.5mm")),
      ("diff_summary", Json::string("高度加高 1cm 至 16cm，灰板升级至 2.8mm")),
      ("change_reason", Json::string("客户追加承重要求")),
    ]),
    taoye,
  )
  assert_eq(j_get_str(rev_c, "rev_label"), "C")
  assert_eq(j_get_str(rev_c, "status"), "draft")
  let rev_c_id = j_get_str(rev_c, "id")

  let frozen_c = store.approve_sample_spec(rev_c_id, Map([]), taoye)
  assert_eq(j_get_str(frozen_c, "status"), "frozen")

  // Old feedback on Rev A & Rev B must still exist in getSampleRequest!
  let req_detail = store.get_sample_request("req_sp2027_021", liangqing)
  match req_detail {
    Object(m) =>
      match m.get("spec_versions") {
        Some(Array(arr)) => assert_eq(arr.length(), 3)
        _ => assert_true(false)
      }
    _ => assert_true(false)
  }
}

///|
test "SA-02: Carrier delivered does NOT auto-confirm physical receipt or technical acceptance; manual feedback requires evidence" {
  let store = @samples_server.Store::open(":memory:")
  defer store.close()
  let liangqing = make_actor(1001, "梁晴", is_sales=true, can_view_address=true)
  let luojie = make_actor(1003, "罗洁", is_custodian=true)

  // SHP-2027-024-01 is currently `in_transit` with unit SP024-A-03
  let trk = store.record_sample_tracking(
    "shp_024_01",
    Map([
      ("source_key", Json::string("ZT8800240003-DELIV")),
      ("status", Json::string("delivered")),
      ("location", Json::string("上海浦东演示点")),
      ("note", Json::string("快递员派送妥投")),
    ]),
    luojie,
  )
  assert_eq(j_get_str(trk, "shipment_status"), "delivered")
  assert_eq(j_get_bool(trk, "auto_confirmed"), false)
  assert_eq(j_get_bool(trk, "auto_physical_received"), false)

  // Unit SP024-A-03 MUST STILL be `in_transit` until explicit physical receipt confirmation!
  let u_before = store.list_sample_units(unit_code="SP024-A-03")
  match u_before {
    Object(m) =>
      match m.get("items") {
        Some(Array(arr)) => {
          assert_eq(arr.length(), 1)
          assert_eq(j_get_str(arr[0], "custody_status"), "in_transit")
        }
        _ => assert_true(false)
      }
    _ => assert_true(false)
  }

  // Confirm physical receipt -> unit moves to `at_customer`, still NO technical confirmation created
  let rcpt = store.confirm_sample_physical_receipt(
    "shp_024_01",
    Map([("note", Json::string("星港前台拆包清点实收"))]),
    liangqing,
  )
  assert_eq(j_get_str(rcpt, "status"), "received_by_customer")
  assert_eq(j_get_bool(rcpt, "technical_confirmation_created"), false)

  // Manual feedback WITHOUT evidence_ref MUST be rejected
  let no_ev_rejected = try {
    let _ = store.record_sample_customer_feedback(
      "spec_024_a",
      Map([
        ("result", Json::string("accepted")),
        ("confirmed_by", Json::string("周明宇")),
      ]),
      liangqing,
    )
    false
  } catch {
    @plugin_kit.BadRequest(code, _) => code == "EVIDENCE_REQUIRED"
    _ => false
  }
  assert_true(no_ev_rejected)

  // Manual feedback WITH evidence_ref succeeds
  let ok_fb = store.record_sample_customer_feedback(
    "spec_024_a",
    Map([
      ("result", Json::string("accepted")),
      ("confirmed_by", Json::string("周明宇")),
      ("evidence_ref", Json::string("MAIL-20270325-XG-OK")),
      ("comments", Json::string("确认无条件接受")),
    ]),
    liangqing,
  )
  assert_eq(j_get_str(ok_fb, "result"), "accepted")
}

///|
test "SA-03: Exclusive unit_claims lock blocks dual borrow/ship; sealed golden sample requires independent dual-approval unseal" {
  let store = @samples_server.Store::open(":memory:")
  defer store.close()
  let liangqing = make_actor(1001, "梁晴", is_sales=true, can_view_address=true)
  let luojie = make_actor(1003, "罗洁", is_custodian=true)
  let guyan = make_actor(1004, "顾言", is_approver=true)

  // 1) Borrow SP024-A-01 succeeds; immediate shipment of SP024-A-01 MUST FAIL (409)
  let ln = store.borrow_sample_units(
    Map([
      ("unit_ids", Json::array([Json::string("unit_sp024_a01")])),
      ("borrower_id", Json::number(1005.0)),
      ("borrower_name", Json::string("沈默")),
      ("purpose", Json::string("展会现场展示")),
    ]),
    luojie,
  )
  assert_eq(j_get_str(ln, "status"), "active")

  let ship_conflict = try {
    let _ = store.create_sample_shipment(
      Map([
        ("unit_ids", Json::array([Json::string("unit_sp024_a01")])),
        ("recipient_name", Json::string("测试收件人")),
      ]),
      liangqing,
    )
    false
  } catch {
    @plugin_kit.Conflict(code, _) =>
      code == "UNIT_NOT_AVAILABLE" || code == "UNIT_CLAIM_CONFLICT"
    _ => false
  }
  assert_true(ship_conflict)

  // 2) Sealed golden sample SP021-B-01 CANNOT be borrowed or shipped directly
  let borrow_sealed = try {
    let _ = store.borrow_sample_units(
      Map([
        ("unit_ids", Json::array([Json::string("unit_sp021_b01")])),
        ("purpose", Json::string("私自借金样")),
      ]),
      luojie,
    )
    false
  } catch {
    @plugin_kit.Conflict(code, _) => code == "GOLDEN_SEALED"
    _ => false
  }
  assert_true(borrow_sealed)

  // 3) Unseal request by luojie (1003) -> self-approval by luojie MUST FAIL; independent approval by guyan (1004) succeeds!
  let unseal_req = store.request_golden_unseal(
    "gs_021_b01",
    Map([
      ("purpose", Json::string("工厂首件产前现场对色")),
      ("target_state", Json::string("available")),
    ]),
    luojie,
  )
  assert_eq(j_get_str(unseal_req, "status"), "unseal_requested")

  let luojie_as_approver = make_actor(
    1003,
    "罗洁",
    is_custodian=true,
    is_approver=true,
  )
  let self_approve_blocked = try {
    let _ = store.review_golden_unseal(
      "gs_021_b01",
      Map([("decision", Json::string("approve"))]),
      luojie_as_approver,
    )
    false
  } catch {
    @plugin_kit.Forbidden(_) => true
    _ => false
  }
  assert_true(self_approve_blocked)

  let approved = store.review_golden_unseal(
    "gs_021_b01",
    Map([
      ("decision", Json::string("approve")),
      ("note", Json::string("审批人顾言独立批准解封")),
    ]),
    guyan,
  )
  assert_eq(j_get_str(approved, "status"), "unsealed")
}

///|
test "SA-04: Damaged unit enters quarantine (unborrowable); independent scrap approval preserves 3 = 1 sealed + 1 customer_retained + 1 scrapped" {
  let store = @samples_server.Store::open(":memory:")
  defer store.close()
  let luojie = make_actor(1003, "罗洁", is_custodian=true)
  let guyan = make_actor(1004, "顾言", is_approver=true)

  // SP021-B-03 is in `quarantine` -> attempting to borrow MUST FAIL
  let borrow_quar = try {
    let _ = store.borrow_sample_units(
      Map([
        ("unit_ids", Json::array([Json::string("unit_sp021_b03")])),
        ("purpose", Json::string("再次借出隔离件")),
      ]),
      luojie,
    )
    false
  } catch {
    @plugin_kit.Conflict(code, _) => code == "UNIT_IN_QUARANTINE"
    _ => false
  }
  assert_true(borrow_quar)

  // Before scrap approval: spec_021_b has total 3 = sealed(1) + customer_retained(1) + quarantine(1)
  let m_before = store.get_sample_metrics(spec_version_id="spec_021_b")
  let cc_before = j_get_obj(m_before, "custody_conservation")
  let bk_before = j_get_obj(cc_before, "buckets")
  assert_eq(j_get_bool(cc_before, "conservation_balanced"), true)
  assert_eq(j_get_int(cc_before, "unit_total"), 3)
  assert_eq(j_get_int(bk_before, "sealed"), 1)
  assert_eq(j_get_int(bk_before, "customer_retained"), 1)
  assert_eq(j_get_int(bk_before, "quarantine"), 1)
  assert_eq(j_get_int(bk_before, "scrapped"), 0)

  // Independent approval of disp_021_003 (requested by 1003, approved by 1004)
  let rev = store.review_sample_disposition(
    "disp_021_003",
    Map([
      ("decision", Json::string("approve")),
      ("note", Json::string("确认无法修复，同意报废")),
    ]),
    guyan,
  )
  assert_eq(j_get_str(rev, "new_custody_status"), "scrapped")

  // After scrap approval: total 3 = sealed(1) + customer_retained(1) + scrapped(1), quarantine(0), available(0)
  let m_after = store.get_sample_metrics(spec_version_id="spec_021_b")
  let cc_after = j_get_obj(m_after, "custody_conservation")
  let bk_after = j_get_obj(cc_after, "buckets")
  assert_eq(j_get_bool(cc_after, "conservation_balanced"), true)
  assert_eq(j_get_int(cc_after, "unit_total"), 3)
  assert_eq(j_get_int(cc_after, "bucket_sum"), 3)
  assert_eq(j_get_int(bk_after, "sealed"), 1)
  assert_eq(j_get_int(bk_after, "customer_retained"), 1)
  assert_eq(j_get_int(bk_after, "scrapped"), 1)
  assert_eq(j_get_int(bk_after, "quarantine"), 0)
  assert_eq(j_get_int(bk_after, "available"), 0)
}

///|
test "SA-05: Public confirmation grant stores digest only, hides internal cost, replays idempotently, rejects diff payload 409, revokes immediately" {
  let store = @samples_server.Store::open(":memory:")
  defer store.close()
  let liangqing = make_actor(1001, "梁晴", is_sales=true, can_view_address=true)

  let raw_token = "tok_high_entropy_demo_secret_0123456789abcdef"
  let grant = store.create_confirmation_grant_with_token(
    "spec_021_b",
    Map([
      ("shipment_id", Json::string("shp_021_01")),
      ("expires_in_hours", Json::number(48.0)),
    ]),
    raw_token,
    liangqing,
  )
  let grant_id = j_get_str(grant, "id")
  let spec_digest = j_get_str(grant, "spec_digest")
  assert_true(spec_digest.length() == 64)

  // Public GET projection MUST NOT leak internal_cost_minor or other customers ("星港")
  let page = store.get_public_confirmation_page(raw_token)
  let page_str = page.stringify()
  assert_true(!page_str.contains("internal_cost_minor"))
  assert_true(!page_str.contains("28000"))
  assert_true(!page_str.contains("星港"))
  assert_eq(j_get_str(page, "rev_label"), "B")

  // Tampered spec_digest MUST return 409
  let tamper_blocked = try {
    let _ = store.submit_public_confirmation(
      raw_token,
      Map([
        ("result", Json::string("accepted")),
        ("confirmed_by", Json::string("林采薇")),
        ("spec_digest", Json::string("tampered_digest_000")),
        ("consent_accepted", Json::boolean(true)),
      ]),
    )
    false
  } catch {
    @plugin_kit.Conflict(code, _) => code == "SPEC_DIGEST_MISMATCH"
    _ => false
  }
  assert_true(tamper_blocked)

  // First valid submit
  let payload : Map[String, Json] = Map([
    ("result", Json::string("accepted")),
    ("comments", Json::string("B版松绿色无条件确认")),
    ("confirmed_by", Json::string("林采薇")),
    ("spec_digest", Json::string(spec_digest)),
    ("consent_accepted", Json::boolean(true)),
  ])
  let sub1 = store.submit_public_confirmation(raw_token, payload)
  assert_eq(j_get_bool(sub1, "idempotent_replay"), false)
  let conf_id_1 = j_get_str(sub1, "id")

  // Exact same payload replay -> 200 idempotent returning SAME confirmation ID!
  let sub2 = store.submit_public_confirmation(raw_token, payload)
  assert_eq(j_get_bool(sub2, "idempotent_replay"), true)
  assert_eq(j_get_str(sub2, "id"), conf_id_1)

  // Different payload replay -> MUST return 409 Conflict!
  let diff_payload_409 = try {
    let _ = store.submit_public_confirmation(
      raw_token,
      Map([
        ("result", Json::string("rejected")),
        ("comments", Json::string("篡改结论为拒绝")),
        ("confirmed_by", Json::string("林采薇")),
        ("spec_digest", Json::string(spec_digest)),
        ("consent_accepted", Json::boolean(true)),
      ]),
    )
    false
  } catch {
    @plugin_kit.Conflict(code, _) => code == "GRANT_ALREADY_USED_DIFF_PAYLOAD"
    _ => false
  }
  assert_true(diff_payload_409)

  // Revoke a fresh grant immediately -> open page cannot submit or view!
  let tok2 = "tok_high_entropy_revoke_test_9876543210fedcba"
  let g2 = store.create_confirmation_grant_with_token(
    "spec_024_a",
    Map([]),
    tok2,
    liangqing,
  )
  let g2_id = j_get_str(g2, "id")
  let g2_digest = j_get_str(g2, "spec_digest")
  let _ = store.revoke_confirmation_grant(g2_id, liangqing)
  let revoked_view = try {
    let _ = store.get_public_confirmation_page(tok2)
    false
  } catch {
    @plugin_kit.Conflict(code, _) => code == "GRANT_REVOKED"
    _ => false
  }
  assert_true(revoked_view)

  let revoked_submit = try {
    let _ = store.submit_public_confirmation(
      tok2,
      Map([
        ("result", Json::string("accepted")),
        ("confirmed_by", Json::string("周明宇")),
        ("spec_digest", Json::string(g2_digest)),
        ("consent_accepted", Json::boolean(true)),
      ]),
    )
    false
  } catch {
    @plugin_kit.Conflict(code, _) => code == "GRANT_REVOKED"
    _ => false
  }
  assert_true(revoked_submit)
  assert_true(grant_id != "")
}

///|
test "SA-06: Planned 5 / received 3 (2 accepted, 1 rejected) creates ONLY 2 units; inventory count flags missing without deleting" {
  let store = @samples_server.Store::open(":memory:")
  defer store.close()
  let taoye = make_actor(1002, "陶野", is_engineer=true)
  let luojie = make_actor(1003, "罗洁", is_custodian=true)

  // Create a build with planned_qty = 5 on frozen spec_024_a
  let bld = store.create_sample_build(
    "spec_024_a",
    Map([
      ("source_type", Json::string("external_factory")),
      ("factory_name", Json::string("余姚五金演示厂")),
      ("planned_qty", Json::number(5.0)),
    ]),
    taoye,
  )
  let bld_id = j_get_str(bld, "id")

  // Invalid receipt where received != accepted + rejected -> MUST FAIL
  let bad_sum = try {
    let _ = store.receive_sample_units(
      bld_id,
      Map([
        ("received_qty", Json::number(3.0)),
        ("accepted_qty", Json::number(3.0)),
        ("rejected_qty", Json::number(1.0)),
      ]),
      taoye,
    )
    false
  } catch {
    @plugin_kit.BadRequest(code, _) => code == "RECEIPT_CONSERVATION_FAILED"
    _ => false
  }
  assert_true(bad_sum)

  // Valid receipt: received 3 = accepted 2 + rejected 1 (planned was 5!) -> creates ONLY 2 units!
  let rcpt = store.receive_sample_units(
    bld_id,
    Map([
      ("received_qty", Json::number(3.0)),
      ("accepted_qty", Json::number(2.0)),
      ("rejected_qty", Json::number(1.0)),
      ("rejected_note", Json::string("1件杯口毛刺拒收隔离")),
      ("location_id", Json::string("loc_cab_b2")),
    ]),
    taoye,
  )
  match rcpt {
    Object(m) =>
      match m.get("created_units") {
        Some(Array(arr)) => assert_eq(arr.length(), 2)
        _ => assert_true(false)
      }
    _ => assert_true(false)
  }

  // Inventory count on loc_cab_b2 omitting SP024-A-02 -> flags discrepancy, NEVER deletes SP024-A-02!
  let cnt = store.count_sample_room(
    Map([
      ("location_id", Json::string("loc_cab_b2")),
      ("counted_unit_codes", Json::array([Json::string("SP024-A-01")])),
      ("notes", Json::string("月末抽盘")),
    ]),
    luojie,
  )
  assert_eq(j_get_str(cnt, "status"), "discrepancy_pending")
  assert_eq(j_get_bool(cnt, "auto_mutated_units"), false)

  // SP024-A-02 MUST still exist and remain `available`!
  let still_there = store.list_sample_units(unit_code="SP024-A-02")
  match still_there {
    Object(m) =>
      match m.get("items") {
        Some(Array(arr)) => {
          assert_eq(arr.length(), 1)
          assert_eq(j_get_str(arr[0], "custody_status"), "available")
        }
        _ => assert_true(false)
      }
    _ => assert_true(false)
  }
}

///|
test "SA-07 & C5: Custody history reconstruction matches live units; overdue sweep dedupes across restarts; AI blocked on H-tier" {
  let store = @samples_server.Store::open(":memory:")
  defer store.close()
  let luojie = make_actor(1003, "罗洁", is_custodian=true)
  let ai_agent = make_actor(
    9999,
    "AI 助手",
    is_admin=true,
    is_sales=true,
    is_engineer=true,
    is_custodian=true,
    is_approver=true,
    is_ai=true,
  )

  // 1) History reconstruction from custody_events must match 100% of live sample_units
  let (ok_recon, checked, mismatches) = store.verify_custody_reconstruction()
  assert_true(ok_recon)
  assert_eq(checked, 6)
  assert_eq(mismatches, 0)

  // 2) Create a loan due 2027-03-01 and sweep twice (simulating server restart) -> only ONE outbox reminder!
  let _ = store.borrow_sample_units(
    Map([
      ("unit_ids", Json::array([Json::string("unit_sp024_a02")])),
      ("borrower_id", Json::number(1005.0)),
      ("borrower_name", Json::string("沈默")),
      ("due_on", Json::string("2027-03-01")),
      ("purpose", Json::string("逾期提醒防重测试")),
    ]),
    luojie,
  )
  let n1 = store.sweep_overdue_loans(today_override="2027-03-10")
  let n2 = store.sweep_overdue_loans(today_override="2027-03-10")
  assert_eq(n1, 1)
  assert_eq(n2, 0)
  assert_eq(store.count_outbox_by_topic("sample_loan_overdue_reminder"), 1)

  // 3) AI caller MUST be blocked on H-tier mutations (approve spec, seal golden, record customer feedback)
  let ai_seal_blocked = try {
    let _ = store.seal_golden_sample(
      Map([
        ("unit_id", Json::string("unit_sp024_a01")),
        ("confirmation_id", Json::string("conf_021_b")),
        ("seal_no", Json::string("GS-AI-BLOCK")),
      ]),
      ai_agent,
    )
    false
  } catch {
    @plugin_kit.Forbidden(_) => true
    _ => false
  }
  assert_true(ai_seal_blocked)

  let ai_fb_blocked = try {
    let _ = store.record_sample_customer_feedback(
      "spec_024_a",
      Map([
        ("result", Json::string("accepted")),
        ("confirmed_by", Json::string("AI伪造")),
        ("evidence_ref", Json::string("FAKE")),
      ]),
      ai_agent,
    )
    false
  } catch {
    @plugin_kit.Forbidden(_) => true
    _ => false
  }
  assert_true(ai_fb_blocked)

  // 4) Idempotency key same payload vs different payload 409 check
  let r1 = store.create_location(
    Map([
      ("code", Json::string("CAB-C9")),
      ("cabinet", Json::string("C区柜")),
      ("shelf", Json::string("9层")),
    ]),
    luojie,
    idem_key="idem-loc-c9",
  )
  let r2 = store.create_location(
    Map([
      ("code", Json::string("CAB-C9")),
      ("cabinet", Json::string("C区柜")),
      ("shelf", Json::string("9层")),
    ]),
    luojie,
    idem_key="idem-loc-c9",
  )
  assert_eq(j_get_str(r1, "id"), j_get_str(r2, "id"))

  let idem_409 = try {
    let _ = store.create_location(
      Map([
        ("code", Json::string("CAB-C9")),
        ("cabinet", Json::string("C区不同柜体")),
        ("shelf", Json::string("9层")),
      ]),
      luojie,
      idem_key="idem-loc-c9",
    )
    false
  } catch {
    @plugin_kit.Conflict(code, _) => code == "IDEMPOTENCY_PAYLOAD_MISMATCH"
    _ => false
  }
  assert_true(idem_409)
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
fn assert_valid_search_entries(entries : Array[Json]) -> Unit raise {
  for item in entries {
    match item {
      Object(e) => {
        assert_true(j_get_str(item, "id") != "")
        assert_true(j_get_str(item, "title") != "")
        match e.get("tags") {
          Some(Array(tags)) => {
            assert_true(tags.length() <= 3)
            for t in tags {
              assert_true(j_get_str(t, "name") != "")
              assert_true(is_valid_search_tone(j_get_str(t, "tone")))
            }
          }
          _ => abort("missing tags array")
        }
        match e.get("open") {
          Some(Object(op)) => {
            assert_eq(op.get("key"), Some(Json::string("home")))
            match op.get("query") {
              Some(Object(q)) =>
                for _, v in q {
                  match v {
                    String(_) | Number(_, ..) | True | False => ()
                    _ => abort("open.query must contain only flat string/number/boolean")
                  }
                }
              _ => abort("missing open.query")
            }
          }
          _ => abort("missing open object")
        }
      }
      _ => abort("entry must be JSON object")
    }
  }
}

///|
async fn with_samples_test_server(
  run : async (@samples_server.AppState, String) -> Unit,
) -> Unit {
  let tmp = @fs.tmpdir(prefix="samples_search_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })
  let sdir = "\{tmp}/public"
  let udir = "\{tmp}/uploads"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(udir, permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file("\{sdir}/index.html", "<!doctype html><html></html>")

  let config : @samples_server.AppConfig = {
    db_path: "\{tmp}/samples.db",
    uploads_dir: udir,
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "samples",
    app_secret: "",
    admin_user_ids: [],
    sales_user_ids: [1001],
    engineer_user_ids: [1002],
    custodian_user_ids: [1003],
    approver_user_ids: [1004],
    address_viewer_ids: [1001],
    skip_seed: false,
    version: "0.1.0",
    dev_bypass_auth: false,
    frame_ancestors: "'self'",
  }
  let app = @samples_server.AppState::init(config)
  defer app.close()

  let eng_no_addr = make_actor(
    1002,
    "陶野",
    is_engineer=true,
    can_view_address=false,
  )
  let sales_with_addr = make_actor(
    1001,
    "梁晴",
    is_sales=true,
    can_view_address=true,
  )
  app.set_auth_hook(
    Some(tok => {
      if tok == "eng-token" {
        Some(eng_no_addr)
      } else if tok == "sales-token" {
        Some(sales_with_addr)
      } else {
        None
      }
    }),
  )

  let addr = @socket.Addr::parse("127.0.0.1:0")
  let srv = @http.Server(addr, reuse_addr=true)
  defer srv.close()
  let base_url = "http://127.0.0.1:\{srv.addr.port()}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))
    run(app, base_url)
  })
}

///|
fn parse_json_obj(raw : String) -> Map[String, Json] {
  let j = @json.parse(raw) catch { e => abort("Invalid JSON: \{e}\n\{raw}") }
  match j {
    Object(m) => m
    _ => abort("Expected JSON object: \{raw}")
  }
}

///|
async test "GET /api/unified-search: 401 auth, entity hits, pagination, empty term, i18n, and address/cost redaction boundary" {
  with_samples_test_server((_app, base_url) => {
    let eng_headers : Map[@http.CaseInsensitiveString, String] = Map([])
    eng_headers[@http.CaseInsensitiveString("Authorization")] = "Bearer eng-token"

    let en_headers : Map[@http.CaseInsensitiveString, String] = Map([])
    en_headers[@http.CaseInsensitiveString("Authorization")] = "Bearer sales-token"
    en_headers[@http.CaseInsensitiveString("Accept-Language")] = "en-US,en;q=0.9"

    // 1. Unauthenticated -> 401
    let (r401, _) = @http.get("\{base_url}/api/unified-search?term=SP-2027-021")
    assert_eq(r401.code, 401)

    // 2. Empty term -> empty entries, isPaginated=false, cursor=null
    let (r_empty, b_empty) = @http.get(
      "\{base_url}/api/unified-search?term=",
      headers=eng_headers,
    )
    assert_eq(r_empty.code, 200)
    let j_empty = parse_json_obj(b_empty.text())
    assert_eq(j_empty.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(j_empty.get("cursor"), Some(Json::null()))
    match j_empty.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("expected empty entries array")
    }

    // 3. Keyword hit across requests, specs, golden sample, units, shipments; verify schema + `q` fallback
    let (r_req, b_req) = @http.get(
      "\{base_url}/api/unified-search?q=SP-2027-021&limit=20",
      headers=eng_headers,
    )
    assert_eq(r_req.code, 200)
    let req_raw = b_req.text()
    let j_req = parse_json_obj(req_raw)
    match j_req.get("entries") {
      Some(Array(arr)) => {
        // Matches request + 2 specs + 1 golden sample + 3 units + 1 shipment = 8 entries
        assert_true(arr.length() >= 5)
        assert_valid_search_entries(arr)
        // Top ranked entry should be the exact code match request SP-2027-021
        assert_eq(j_get_str(arr[0], "id"), "req_sp2027_021")
      }
      _ => abort("missing entries")
    }

    // 4. Golden sample hit by seal_no (GS-2027-001) & Unit hit by unit_code (SP024-A-01)
    let (r_gs, b_gs) = @http.get(
      "\{base_url}/api/unified-search?term=GS-2027-001",
      headers=eng_headers,
    )
    assert_eq(r_gs.code, 200)
    match parse_json_obj(b_gs.text()).get("entries") {
      Some(Array(arr)) => {
        assert_true(arr.length() >= 1)
        assert_valid_search_entries(arr)
        assert_eq(j_get_str(arr[0], "id"), "gs_021_b01")
      }
      _ => abort("expected golden sample hit")
    }

    let (r_u, b_u) = @http.get(
      "\{base_url}/api/unified-search?term=SP024-A-01",
      headers=eng_headers,
    )
    assert_eq(r_u.code, 200)
    match parse_json_obj(b_u.text()).get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 1)
        assert_valid_search_entries(arr)
        assert_eq(j_get_str(arr[0], "id"), "unit_sp024_a01")
      }
      _ => abort("expected unit hit")
    }

    // 5. Shipment hit by tracking_no (SF9900210002) & Loan hit (LN-2027-008)
    let (r_sh, b_sh) = @http.get(
      "\{base_url}/api/unified-search?term=SF9900210002",
      headers=eng_headers,
    )
    assert_eq(r_sh.code, 200)
    let sh_raw = b_sh.text()
    match parse_json_obj(sh_raw).get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 1)
        assert_valid_search_entries(arr)
        assert_eq(j_get_str(arr[0], "id"), "shp_021_01")
      }
      _ => abort("expected shipment hit")
    }
    // CRITICAL REDACTION BOUNDARY: Plaintext address, masked phone, and internal cost MUST NEVER appear!
    assert_true(!sh_raw.contains("清河路"))
    assert_true(!sh_raw.contains("188"))
    assert_true(!sh_raw.contains("138****4201"))
    assert_true(!req_raw.contains("清河路"))
    assert_true(!req_raw.contains("28000"))

    // Searching directly for plaintext shipping address MUST NOT match anything!
    let (r_addr1, b_addr1) = @http.get(
      "\{base_url}/api/unified-search?term=%E6%B8%85%E6%B2%B3%E8%B7%AF",
      headers=eng_headers,
    )
    assert_eq(r_addr1.code, 200)
    match parse_json_obj(b_addr1.text()).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("plaintext address must not match")
    }
    let (r_addr2, b_addr2) = @http.get(
      "\{base_url}/api/unified-search?term=%E4%BA%91%E5%B8%86%E8%B7%AF",
      headers=eng_headers,
    )
    assert_eq(r_addr2.code, 200)
    match parse_json_obj(b_addr2.text()).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("plaintext address must not match")
    }

    let (r_ln, b_ln) = @http.get(
      "\{base_url}/api/unified-search?term=LN-2027-008",
      headers=eng_headers,
    )
    assert_eq(r_ln.code, 200)
    match parse_json_obj(b_ln.text()).get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 1)
        assert_valid_search_entries(arr)
        assert_eq(j_get_str(arr[0], "id"), "loan_021_008")
      }
      _ => abort("expected loan hit")
    }

    // 6. Cursor pagination (limit=2, cursor=0 -> cursor="2" -> cursor="4") with zero overlap
    let (r_p1, b_p1) = @http.get(
      "\{base_url}/api/unified-search?term=SP-2027-021&limit=2&cursor=0",
      headers=eng_headers,
    )
    assert_eq(r_p1.code, 200)
    let j_p1 = parse_json_obj(b_p1.text())
    assert_eq(j_p1.get("isPaginated"), Some(Json::boolean(true)))
    assert_eq(j_p1.get("cursor"), Some(Json::string("2")))
    let p1_ids : Array[String] = []
    match j_p1.get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 2)
        for item in arr {
          p1_ids.push(j_get_str(item, "id"))
        }
      }
      _ => abort("missing p1 entries")
    }

    let (r_p2, b_p2) = @http.get(
      "\{base_url}/api/unified-search?term=SP-2027-021&limit=2&cursor=2",
      headers=eng_headers,
    )
    assert_eq(r_p2.code, 200)
    let j_p2 = parse_json_obj(b_p2.text())
    assert_eq(j_p2.get("isPaginated"), Some(Json::boolean(true)))
    assert_eq(j_p2.get("cursor"), Some(Json::string("4")))
    match j_p2.get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 2)
        for item in arr {
          let id = j_get_str(item, "id")
          assert_true(!p1_ids.contains(id))
        }
      }
      _ => abort("missing p2 entries")
    }

    // 7. Accept-Language: en-US returns English labels and still redacts address
    let (r_en, b_en) = @http.get(
      "\{base_url}/api/unified-search?term=SHP-2027-024-01",
      headers=en_headers,
    )
    assert_eq(r_en.code, 200)
    let en_raw = b_en.text()
    assert_true(en_raw.contains("Shipment"))
    assert_true(en_raw.contains("In Transit"))
    assert_true(!en_raw.contains("云帆路"))
  })
}
