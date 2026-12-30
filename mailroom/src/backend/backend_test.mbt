///|
/// Comprehensive unit tests, all 5 mandatory release-blocking invariant tests,
/// and live HTTP/concurrency integration tests for Mailroom (`mailroom`).

///|
fn make_user(
  userid : Int32,
  name : String,
  depot_ids~ : Array[Int32] = [],
  supervisor_depot_ids~ : Array[Int32] = [],
  is_admin~ : Bool = false,
  is_supervisor~ : Bool = false,
  is_clerk~ : Bool = false,
  is_finance~ : Bool = false,
) -> @mailroom_server.AuthUser {
  let roles : Array[String] = ["employee"]
  if is_admin { roles.push("admin") }
  if is_supervisor { roles.push("supervisor") }
  if is_clerk { roles.push("clerk") }
  if is_finance { roles.push("finance") }
  {
    userid,
    nickname: name,
    email: "\{name}@example.com",
    avatar: "",
    roles,
    depot_ids,
    supervisor_depot_ids,
    is_admin,
    is_supervisor,
    is_clerk,
    is_finance,
    token: "tok_\{userid}",
  }
}

///|
/// BLOCKING CASE #1:
/// Same waybill with 3 sub-units (`package_units`): picking 2 units leaves 1 `stored` unit
/// and transitions parcel status to `partial_picked`; picking the remaining 1 transitions
/// to `picked` and immediately invalidates the pickup code.
async test "blocking #1: 3-unit parcel partial pickup of 2 leaves 1 (partial_picked) then final pick closes" {
  let store = @mailroom_server.Store::open(":memory:", skip_seed=true)
  defer store.close()
  let clerk = make_user(10, "前台甲", depot_ids=[1], is_clerk=true)
  let parcel = store.intake_parcel(
    1, "顺丰速运", "SF-2026-0003-MULTI", 3, 1001, "张敏", "产品研发部", "4821",
    0, "A-01", false, false, false, "BATCH-B1", "3箱显示器", clerk,
  )
  assert_eq(parcel.unit_count, 3)
  assert_eq(parcel.picked_unit_count, 0)
  assert_eq(parcel.status, "ready")
  assert_true(parcel.pickup_code_plain != "")

  let units = store.list_package_units(parcel.id)
  assert_eq(units.length(), 3)

  // Pick 2 of 3 units
  let (p_after_2, u_after_2, picked_now) = store.verify_and_pickup(
    1,
    parcel.id,
    parcel.pickup_code_plain,
    "code",
    [units[0].id, units[1].id],
    0,
    "先领两箱",
    clerk,
  )
  assert_eq(picked_now, 2)
  assert_eq(p_after_2.status, "partial_picked")
  assert_eq(p_after_2.picked_unit_count, 2)
  let stored_left = u_after_2.filter(u => u.status == "stored")
  assert_eq(stored_left.length(), 1)
  assert_eq(stored_left[0].id, units[2].id)

  // Pick remaining 1 unit
  let (p_final, u_final, picked_last) = store.verify_and_pickup(
    1,
    parcel.id,
    parcel.pickup_code_plain,
    "code",
    [units[2].id],
    0,
    "领完剩余1箱",
    clerk,
  )
  assert_eq(picked_last, 1)
  assert_eq(p_final.status, "picked")
  assert_eq(p_final.picked_unit_count, 3)
  assert_eq(u_final.filter(u => u.status == "stored").length(), 0)
  assert_eq(p_final.pickup_code_plain, "")

  // Reusing the old code after completion MUST fail with CODE_INVALIDATED
  let reuse_failed = try {
    let _ = store.verify_and_pickup(
      1, parcel.id, parcel.pickup_code_plain, "code", [], 0, "", clerk,
    )
    false
  } catch {
    e => @plugin_kit.api_fail_message(e).contains("CODE_INVALIDATED")
  }
  assert_true(reuse_failed)
}

///|
/// BLOCKING CASE #2:
/// Reassigning recipient OR revoking a proxy grant IMMEDIATELY invalidates the old pickup/proxy code!
async test "blocking #2: reassigning recipient or revoking proxy grant immediately invalidates old code" {
  let store = @mailroom_server.Store::open(":memory:", skip_seed=true)
  defer store.close()
  let clerk = make_user(10, "前台甲", depot_ids=[1], is_clerk=true)
  let owner = make_user(1001, "张敏")

  // Part A: Reassign recipient invalidates old personal code & active proxy grant
  let p1 = store.intake_parcel(
    1, "京东物流", "JD-REASSIGN-01", 1, 1001, "张敏", "产品研发部", "4821",
    0, "A-01", false, false, false, "B2", "", clerk,
  )
  let old_personal_code = p1.pickup_code_plain
  let grant1 = store.create_pickup_grant(p1.id, 1003, "林致远", 12, owner)
  let old_proxy_code = grant1.short_code

  let p1_new = store.reassign_parcel(
    p1.id, 1002, "张敏", "市场品牌部", "9305", "尾号核对改派", clerk,
  )
  assert_eq(p1_new.recipient_userid, 1002)
  assert_true(p1_new.pickup_code_plain != old_personal_code)

  // Old personal code rejected with CODE_INVALIDATED
  let old_code_rejected = try {
    let _ = store.verify_and_pickup(1, "", old_personal_code, "code", [], 0, "", clerk)
    false
  } catch {
    e => @plugin_kit.api_fail_message(e).contains("CODE_INVALIDATED")
  }
  assert_true(old_code_rejected)

  // Old proxy code also rejected because reassignment auto-revoked grants
  let old_proxy_rejected = try {
    let _ = store.verify_and_pickup(1, "", old_proxy_code, "code", [], 0, "", clerk)
    false
  } catch {
    e => @plugin_kit.api_fail_message(e).contains("CODE_INVALIDATED")
  }
  assert_true(old_proxy_rejected)

  // New personal code works
  let (picked, _, cnt) = store.verify_and_pickup(
    1, "", p1_new.pickup_code_plain, "code", [], 0, "核验新码", clerk,
  )
  assert_eq(cnt, 1)
  assert_eq(picked.status, "picked")

  // Part B: Explicitly revoking a proxy grant invalidates its short code immediately
  let p2 = store.intake_parcel(
    1, "中通快递", "ZTO-REVOKE-02", 1, 1001, "张敏", "产品研发部", "4821",
    0, "A-02", false, false, false, "B2", "", clerk,
  )
  let grant2 = store.create_pickup_grant(p2.id, 1003, "林致远", 24, owner)
  let _ = store.revoke_pickup_grant(grant2.id, "本人改自取", owner)
  let revoked_rejected = try {
    let _ = store.verify_and_pickup(1, "", grant2.short_code, "code", [], 0, "", clerk)
    false
  } catch {
    e => @plugin_kit.api_fail_message(e).contains("CODE_INVALIDATED")
  }
  assert_true(revoked_rejected)
}

///|
/// BLOCKING CASE #3:
/// Valuable parcels strictly forbid proxy authorization (VALUABLE_NO_PROXY),
/// and exceeding per-site short-code failure threshold triggers cooldown (CODE_COOLDOWN).
async test "blocking #3: valuable parcel rejects proxy grant and failed short-codes trigger cooldown" {
  let store = @mailroom_server.Store::open(":memory:", skip_seed=true)
  defer store.close()
  // Set depot #1 failure threshold to 3 for crisp test
  let _ = store.save_depot(1, "HQ-A", "总部收发室", "总部园区", "Asia/Shanghai", 7, "24,72", 3, 120, 0)
  let clerk = make_user(10, "前台甲", depot_ids=[1], is_clerk=true)
  let owner = make_user(1004, "苏晚晴")

  let val_parcel = store.intake_parcel(
    1, "顺丰速运", "SF-VALUABLE-99", 1, 1004, "苏晚晴", "财务法务部", "2289",
    0, "V-01", false, true, false, "B3", "贵重UKey", clerk,
  )
  assert_true(val_parcel.is_valuable)

  // Proxy grant on valuable parcel MUST fail with VALUABLE_NO_PROXY
  let proxy_blocked = try {
    let _ = store.create_pickup_grant(val_parcel.id, 1003, "林致远", 24, owner)
    false
  } catch {
    e => @plugin_kit.api_fail_message(e).contains("VALUABLE_NO_PROXY")
  }
  assert_true(proxy_blocked)

  // Wrong short codes: 1st & 2nd fail with NotFound; 3rd triggers CODE_COOLDOWN; 4th even with VALID code is blocked!
  for i in 1..<=2 {
    let failed = try {
      let _ = store.verify_and_pickup(1, "", "BAD00\{i}", "code", [], 0, "", clerk)
      false
    } catch {
      e => !@plugin_kit.api_fail_message(e).contains("CODE_COOLDOWN")
    }
    assert_true(failed)
  }
  let third_triggers_cd = try {
    let _ = store.verify_and_pickup(1, "", "BAD003", "code", [], 0, "", clerk)
    false
  } catch {
    e => @plugin_kit.api_fail_message(e).contains("CODE_COOLDOWN")
  }
  assert_true(third_triggers_cd)

  // Even presenting the REAL valid pickup code during cooldown is blocked!
  let blocked_during_cd = try {
    let _ = store.verify_and_pickup(
      1, "", val_parcel.pickup_code_plain, "code", [], 0, "", clerk,
    )
    false
  } catch {
    e => @plugin_kit.api_fail_message(e).contains("CODE_COOLDOWN")
  }
  assert_true(blocked_during_cd)
}

///|
/// BLOCKING CASE #4:
/// During an active inventory count, a parcel legitimately picked up is automatically
/// reconciled (`auto_reconciled`) based on latest custody state/events and NEVER flagged `missing`!
async test "blocking #4: inventory count auto-reconciles parcels picked mid-count without false missing" {
  let store = @mailroom_server.Store::open(":memory:", skip_seed=true)
  defer store.close()
  let clerk = make_user(10, "前台甲", depot_ids=[1], is_clerk=true)

  let p_stay = store.intake_parcel(
    1, "顺丰速运", "SF-CNT-STAY", 1, 1001, "张敏", "产品研发部", "4821",
    0, "A-01", false, false, false, "B4", "", clerk,
  )
  let p_pick = store.intake_parcel(
    1, "圆通速递", "YT-CNT-PICKED", 1, 1002, "张敏", "市场品牌部", "9305",
    0, "A-01", false, false, false, "B4", "", clerk,
  )

  // Start inventory count -> expected = 2
  let count = store.start_inventory_count(1, 0, "午班盘点", 11, "前台乙", "正常交接", clerk)
  assert_eq(count.expected_total, 2)

  // Scan p_stay
  let (c1, it1) = store.scan_inventory_item(count.id, p_stay.tracking_no, "A-01", clerk)
  assert_eq(it1.result, "matched")
  assert_eq(c1.scanned_total, 1)

  // Meanwhile, recipient legitimately picks up p_pick while count is still in progress!
  let (p_picked, _, _) = store.verify_and_pickup(
    1, p_pick.id, p_pick.pickup_code_plain, "code", [], 0, "盘点期间正常领取", clerk,
  )
  assert_eq(p_picked.status, "picked")

  // Complete count -> p_pick MUST be auto_reconciled, missing_total MUST be 0!
  let completed = store.reconcile_inventory_count(count.id, finish=true)
  assert_eq(completed.status, "completed")
  assert_eq(completed.expected_total, 2)
  assert_eq(completed.scanned_total, 1)
  assert_eq(completed.auto_reconciled_total, 1)
  assert_eq(completed.missing_total, 0)

  let items = store.list_inventory_count_items(count.id)
  let reconciled = items.filter(it => it.parcel_id == p_pick.id)
  assert_eq(reconciled.length(), 1)
  assert_eq(reconciled[0].result, "auto_reconciled")
}

///|
/// BLOCKING CASE #5 & Full HTTP/Concurrency Integration Test:
/// - Cross-site clerk zero-leak isolation (HTTP 403/404 sanitized)
/// - HTTP 410 on invalidated old pickup/proxy code
/// - HTTP 403 VALUABLE_NO_PROXY + HTTP 429 CODE_COOLDOWN
/// - Dispute opening + supervisor witnessed return preserving full custody history
/// - Photo retention cleanup respecting dispute_frozen exemption
/// - Concurrent duplicate intake idempotency / waybill deduplication
async test "blocking #5 + http integration: cross-site zero-leak, HTTP status codes, disputes & concurrency" {
  let config : @mailroom_server.AppConfig = {
    db_path: ":memory:",
    upload_dir: "/tmp/mailroom-test-uploads",
    static_dir: "/tmp",
    dootask_server: "http://127.0.0.1:9",
    app_id: "mailroom",
    app_secret: "",
    admin_user_ids: [1],
    supervisor_user_ids: [],
    default_timezone: "Asia/Shanghai",
    photo_retention_days: 7,
    skip_seed: false,
    version: "0.1.0",
    dev_bypass_auth: false,
  }
  let app = @mailroom_server.AppState::init(config)
  defer app.close()

  // Demo seed has Depot 1 (HQ-A) and Depot 2 (RD-B, with parcel pcl_demo_06 / SF7700112233 / 林致远)
  app.set_auth_hook(
    Some(tok => {
      if tok == "admin_tok" {
        Some(make_user(1, "Admin", depot_ids=[1, 2], supervisor_depot_ids=[1, 2], is_admin=true, is_supervisor=true, is_clerk=true, is_finance=true))
      } else if tok == "clerk_hq_tok" {
        Some(make_user(20, "总部前台", depot_ids=[1], is_clerk=true))
      } else if tok == "sup_hq_tok" {
        Some(make_user(21, "总部主管", depot_ids=[1], supervisor_depot_ids=[1], is_supervisor=true))
      } else if tok == "emp_1004_tok" {
        Some(make_user(1004, "苏晚晴"))
      } else if tok == "emp_1001_tok" {
        Some(make_user(1001, "张敏"))
      } else {
        None
      }
    }),
  )

  let addr = @socket.Addr::parse("127.0.0.1:0")
  let srv = @http.Server(addr, reuse_addr=true)
  defer srv.close()
  let port = srv.addr.port()
  let base = "http://127.0.0.1:\{port}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))

    let hq_hdr : Map[@http.CaseInsensitiveString, String] = Map([])
    hq_hdr[@http.CaseInsensitiveString("Authorization")] = "Bearer clerk_hq_tok"
    hq_hdr[@http.CaseInsensitiveString("Content-Type")] = "application/json"

    let sup_hdr : Map[@http.CaseInsensitiveString, String] = Map([])
    sup_hdr[@http.CaseInsensitiveString("Authorization")] = "Bearer sup_hq_tok"
    sup_hdr[@http.CaseInsensitiveString("Content-Type")] = "application/json"

    let emp4_hdr : Map[@http.CaseInsensitiveString, String] = Map([])
    emp4_hdr[@http.CaseInsensitiveString("Authorization")] = "Bearer emp_1004_tok"
    emp4_hdr[@http.CaseInsensitiveString("Content-Type")] = "application/json"

    let emp1_hdr : Map[@http.CaseInsensitiveString, String] = Map([])
    emp1_hdr[@http.CaseInsensitiveString("Authorization")] = "Bearer emp_1001_tok"
    emp1_hdr[@http.CaseInsensitiveString("Content-Type")] = "application/json"

    // 1. Health check
    let (h_resp, _) = @http.get("\{base}/api/health")
    assert_eq(h_resp.code, 200)

    // 2. BLOCKING #5: HQ-A clerk scans RD-B waybill SF7700112233 -> 404 sanitized, zero leak!
    let (scan_resp, scan_body) = @http.get(
      "\{base}/api/parcels/scan?code=SF7700112233",
      headers=hq_hdr,
    )
    assert_eq(scan_resp.code, 404)
    let scan_txt = scan_body.text()
    assert_false(scan_txt.contains("林致远"))
    assert_false(scan_txt.contains("B-01"))
    assert_false(scan_txt.contains("研发测试主板"))

    // HQ-A clerk directly fetches RD-B parcel by ID -> 404 sanitized!
    let (get_rd_resp, get_rd_body) = @http.get(
      "\{base}/api/parcels/pcl_demo_06",
      headers=hq_hdr,
    )
    assert_eq(get_rd_resp.code, 404)
    assert_false(get_rd_body.text().contains("SF7700112233"))

    // HQ-A clerk tries listing depot 2 -> 403 Forbidden!
    let (list_rd_resp, _) = @http.get(
      "\{base}/api/parcels?depot_id=2",
      headers=hq_hdr,
    )
    assert_eq(list_rd_resp.code, 403)

    // 3. Valuable parcel (pcl_demo_03 owned by 1004) proxy grant -> HTTP 403 VALUABLE_NO_PROXY
    let (val_resp, val_body) = @http.post(
      "\{base}/api/parcels/pcl_demo_03/grants",
      "{\"delegate_userid\":1003,\"delegate_name\":\"林致远\"}",
      headers=emp4_hdr,
    )
    assert_eq(val_resp.code, 403)
    assert_true(val_body.text().contains("VALUABLE_NO_PROXY"))

    // 4. Create valid proxy grant on pcl_demo_01 (owned by 1001), view public voucher (sanitized!), then revoke -> HTTP 410
    let (gr_resp, gr_body) = @http.post(
      "\{base}/api/parcels/pcl_demo_01/grants",
      "{\"delegate_userid\":1003,\"delegate_name\":\"林致远\",\"ttl_hours\":12}",
      headers=emp1_hdr,
    )
    assert_eq(gr_resp.code, 201)
    let (grant_id, share_tok, short_code) = match @json.parse(gr_body.text()) {
      Object(m) => (
        @mailroom_server.json_str(m, "id", ""),
        @mailroom_server.json_str(m, "share_token", ""),
        @mailroom_server.json_str(m, "short_code", ""),
      )
      _ => ("", "", "")
    }
    assert_true(grant_id != "" && share_tok != "" && short_code != "")

    // Public voucher endpoint exposes ONLY site + masked tracking no, NEVER full name/dept/notes
    let (pub_resp, pub_body) = @http.get("\{base}/api/public/grants/\{share_tok}")
    assert_eq(pub_resp.code, 200)
    let pub_txt = pub_body.text()
    assert_true(pub_txt.contains("总部大厦收发室"))
    assert_true(pub_txt.contains("****"))
    assert_false(pub_txt.contains("张敏"))
    assert_false(pub_txt.contains("产品研发部"))
    assert_false(pub_txt.contains("SF1029384756"))

    // Revoke grant -> using old short_code MUST return HTTP 410 Gone
    let (rev_resp, _) = @http.post(
      "\{base}/api/grants/\{grant_id}/revoke",
      "{\"reason\":\"本人稍后自取\"}",
      headers=emp1_hdr,
    )
    assert_eq(rev_resp.code, 200)
    let (verify_old_resp, verify_old_body) = @http.post(
      "\{base}/api/pickup/verify",
      "{\"depot_id\":1,\"code\":\"\{short_code}\"}",
      headers=hq_hdr,
    )
    assert_eq(verify_old_resp.code, 410)
    assert_true(verify_old_body.text().contains("CODE_INVALIDATED"))

    // 5. Dispute lifecycle: pick 1 unit of pcl_demo_01 -> open dispute -> supervisor witnesses return -> new code issued & full history kept
    let (pk1_resp, _) = @http.post(
      "\{base}/api/pickup/verify",
      "{\"depot_id\":1,\"parcel_id\":\"pcl_demo_01\",\"code\":\"K8M4P2\",\"pick_count\":1}",
      headers=hq_hdr,
    )
    assert_eq(pk1_resp.code, 200)
    let (dsp_resp, dsp_body) = @http.post(
      "\{base}/api/disputes",
      "{\"parcel_id\":\"pcl_demo_01\",\"reason\":\"同事错领第一箱\"}",
      headers=emp1_hdr,
    )
    assert_eq(dsp_resp.code, 201)
    let dsp_id = match @json.parse(dsp_body.text()) {
      Object(m) => @mailroom_server.json_str(m, "id", "")
      _ => ""
    }
    // Clerk cannot witness return (403); Supervisor witnesses return (200)
    let (clerk_wit_resp, _) = @http.post(
      "\{base}/api/disputes/\{dsp_id}/witness-return",
      "{\"resolution_note\":\"越权测试\"}",
      headers=hq_hdr,
    )
    assert_eq(clerk_wit_resp.code, 403)
    let (sup_wit_resp, sup_wit_body) = @http.post(
      "\{base}/api/disputes/\{dsp_id}/witness-return",
      "{\"resolution_note\":\"现场核对实物归还，重发新码\"}",
      headers=sup_hdr,
    )
    assert_eq(sup_wit_resp.code, 200)
    assert_true(sup_wit_body.text().contains("reissued_code"))
    let events = app.store.list_custody_events("pcl_demo_01")
    assert_true(events.iter().any(e => e.event_type == "dispute_opened"))
    assert_true(events.iter().any(e => e.event_type == "dispute_returned"))

    // 6. Concurrent duplicate intake of same waybill -> exactly 1 succeeds (201), 1 conflicts (409)
    let dup_body = "{\"depot_id\":1,\"carrier\":\"顺丰速运\",\"tracking_no\":\"SF-CONC-8888\",\"unit_count\":2,\"recipient_userid\":1001,\"shelf_code\":\"A-01\"}"
    @async.with_task_group(cg => {
      let t1 = cg.spawn(() => @http.post("\{base}/api/parcels/intake", dup_body, headers=hq_hdr))
      let t2 = cg.spawn(() => @http.post("\{base}/api/parcels/intake", dup_body, headers=hq_hdr))
      let (r1, _) = t1.wait()
      let (r2, _) = t2.wait()
      assert_true((r1.code == 201 && r2.code == 409) || (r1.code == 409 && r2.code == 201))
    })

    // 7. Shelf CSV import & outbound billing CSV export
    let (csv_imp_resp, csv_imp_body) = @http.post(
      "\{base}/api/shelves/import-csv",
      "{\"depot_id\":1,\"csv\":\"code,zone,rack_type,capacity\\nA-03,标准区,standard,60\\nC-02,冷藏柜,cold,25\"}",
      headers=hq_hdr,
    )
    assert_eq(csv_imp_resp.code, 200)
    assert_true(csv_imp_body.text().contains("\"imported\":2"))

    let (exp_resp, exp_body) = @http.get("\{base}/api/exports/outbound.csv", headers=sup_hdr)
    assert_eq(exp_resp.code, 200)
    assert_true(exp_body.text().contains("OUT-2026-0001"))
  })
}

///|
/// Additional unit test: photo retention cleanup cleans expired photos on normal parcels
/// while preserving photos on dispute-frozen parcels!
async test "photo retention cleanup exempts dispute-frozen parcels" {
  let store = @mailroom_server.Store::open(
    ":memory:",
    upload_dir="/tmp/mailroom-photo-test",
    skip_seed=true,
  )
  defer store.close()
  let clerk = make_user(10, "前台甲", depot_ids=[1], is_clerk=true)
  let p_normal = store.intake_parcel(
    1, "顺丰速运", "SF-PHO-1", 1, 1001, "张敏", "产品研发部", "4821",
    0, "A-01", false, false, true, "BPHO", "", clerk,
  )
  let p_frozen = store.intake_parcel(
    1, "顺丰速运", "SF-PHO-2", 1, 1001, "张敏", "产品研发部", "4821",
    0, "A-01", false, false, true, "BPHO", "", clerk,
  )
  // Minimal valid 1x1 PNG bytes
  let png_bytes : Bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\x0aIDATx\x9cc\x00\x01\x00\x00\x05\x00\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82"
  let ph1 = store.save_parcel_photo(p_normal.id, "damage", "d1.png", "image/png", png_bytes, clerk)
  let ph2 = store.save_parcel_photo(p_frozen.id, "damage", "d2.png", "image/png", png_bytes, clerk)
  assert_eq(ph1.kind, "damage")
  assert_eq(ph2.kind, "damage")

  // Freeze p_frozen via opening a dispute
  let _ = store.open_dispute(p_frozen.id, "包裹破损争议", clerk)

  // Sweep with future timestamp 2099-01-01 -> cleans ph1, preserves ph2!
  let cleaned = store.cleanup_expired_photos(as_of_iso="2099-01-01T00:00:00Z")
  assert_eq(cleaned, 1)
  assert_eq(store.list_parcel_photos(p_normal.id).length(), 0)
  assert_eq(store.list_parcel_photos(p_frozen.id).length(), 1)
}

///|
/// Federated Search (Protocol §1.5) integration tests:
/// - Search hits across incoming parcels, outbound shipments, and active delegated proxy grants
/// - Empty term returns empty entries + isPaginated=false + cursor=null
/// - Fallback `q` param, `limit` clamping, and cursor pagination
/// - Strict permission isolation (normal user cannot see other users' private parcels/outbounds or unclaimed parcels;
///   cross-site clerk zero-leak; non-owner cannot brute-force pickup codes)
/// - Tag count <= 3, valid tones, Accept-Language zh/en, flat primitive open.query
async test "unified search: hits, empty term, pagination, permission isolation, and tag contract" {
  let config : @mailroom_server.AppConfig = {
    db_path: ":memory:",
    upload_dir: "/tmp/mailroom-search-test-uploads",
    static_dir: "/tmp",
    dootask_server: "http://127.0.0.1:9",
    app_id: "mailroom",
    app_secret: "",
    admin_user_ids: [1],
    supervisor_user_ids: [],
    default_timezone: "Asia/Shanghai",
    photo_retention_days: 7,
    skip_seed: false,
    version: "0.1.0",
    dev_bypass_auth: false,
  }
  let app = @mailroom_server.AppState::init(config)
  defer app.close()

  app.set_auth_hook(
    Some(tok => {
      if tok == "admin_tok" {
        Some(make_user(1, "Admin", depot_ids=[1, 2], supervisor_depot_ids=[1, 2], is_admin=true, is_supervisor=true, is_clerk=true, is_finance=true))
      } else if tok == "clerk_hq_tok" {
        Some(make_user(20, "总部前台", depot_ids=[1], is_clerk=true))
      } else if tok == "emp_1001_tok" {
        Some(make_user(1001, "张敏"))
      } else if tok == "emp_1003_tok" {
        Some(make_user(1003, "林致远"))
      } else if tok == "emp_9999_tok" {
        Some(make_user(9999, "路人甲"))
      } else {
        None
      }
    }),
  )

  let addr = @socket.Addr::parse("127.0.0.1:0")
  let srv = @http.Server(addr, reuse_addr=true)
  defer srv.close()
  let port = srv.addr.port()
  let base = "http://127.0.0.1:\{port}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))

    let mk_hdr = (tok : String, lang : String) => {
      let h : Map[@http.CaseInsensitiveString, String] = Map([])
      h[@http.CaseInsensitiveString("Authorization")] = "Bearer \{tok}"
      h[@http.CaseInsensitiveString("Accept-Language")] = lang
      h
    }
    let admin_zh = mk_hdr("admin_tok", "zh-CN")
    let admin_en = mk_hdr("admin_tok", "en-US")
    let clerk_hq = mk_hdr("clerk_hq_tok", "zh-CN")
    let emp1 = mk_hdr("emp_1001_tok", "zh-CN")
    let emp3 = mk_hdr("emp_1003_tok", "zh-CN")
    let emp9 = mk_hdr("emp_9999_tok", "zh-CN")

    let valid_tones = ["success", "danger", "warning", "info", "muted"]

    // 1. Unauthenticated request rejected with 401
    let (unauth_resp, _) = @http.get("\{base}/api/unified-search?term=2026")
    assert_eq(unauth_resp.code, 401)

    // 2. Empty term returns empty entries, isPaginated=false, cursor=null
    let (empty_resp, empty_body) = @http.get(
      "\{base}/api/unified-search?term=",
      headers=admin_zh,
    )
    assert_eq(empty_resp.code, 200)
    match @json.parse(empty_body.text()) {
      Object(m) => {
        match m.get("entries") {
          Some(Array(arr)) => assert_eq(arr.length(), 0)
          _ => fail("entries must be array")
        }
        assert_eq(@mailroom_server.json_bool(m, "isPaginated", true), false)
        match m.get("cursor") {
          Some(Null) => ()
          _ => fail("cursor must be null for empty term")
        }
      }
      _ => fail("invalid json response")
    }

    // 3. Admin searches "2026" -> hits both parcels (6) and outbound shipments (2) = 8 total;
    // test pagination with limit=3 across all pages + verify tag limits & flat primitive open.query
    let seen_ids : Array[String] = []
    let mut cursor = "0"
    let mut page_count = 0
    while true {
      let (p_resp, p_body) = @http.get(
        "\{base}/api/unified-search?term=2026&limit=3&cursor=\{cursor}",
        headers=admin_zh,
      )
      assert_eq(p_resp.code, 200)
      page_count += 1
      match @json.parse(p_body.text()) {
        Object(m) => {
          let entries = match m.get("entries") {
            Some(Array(arr)) => arr
            _ => fail("entries must be array")
          }
          assert_true(entries.length() <= 3)
          for item in entries {
            match item {
              Object(e) => {
                let id = @mailroom_server.json_str(e, "id", "")
                let title = @mailroom_server.json_str(e, "title", "")
                assert_true(id != "" && title != "")
                assert_false(seen_ids.contains(id))
                seen_ids.push(id)
                // Verify tags <= 3 and valid tones
                match e.get("tags") {
                  Some(Array(tags)) => {
                    assert_true(tags.length() <= 3)
                    for t in tags {
                      match t {
                        Object(tm) => {
                          let tone = @mailroom_server.json_str(tm, "tone", "")
                          assert_true(valid_tones.contains(tone))
                        }
                        _ => fail("tag must be object")
                      }
                    }
                  }
                  _ => fail("tags must be array")
                }
                // Verify open.key == "home" and flat primitive open.query
                match e.get("open") {
                  Some(Object(om)) => {
                    assert_eq(@mailroom_server.json_str(om, "key", ""), "home")
                    match om.get("query") {
                      Some(Object(qm)) =>
                        for _, qv in qm {
                          match qv {
                            String(_) | Number(_) | True | False => ()
                            _ => fail("open.query must contain only flat primitives")
                          }
                        }
                      _ => fail("open.query must be object")
                    }
                  }
                  _ => fail("open must be object")
                }
              }
              _ => fail("entry must be object")
            }
          }
          let is_pag = @mailroom_server.json_bool(m, "isPaginated", false)
          if !is_pag {
            match m.get("cursor") {
              Some(Null) => ()
              _ => fail("final page cursor must be null")
            }
            break
          }
          cursor = @mailroom_server.json_str(m, "cursor", "")
          assert_true(cursor != "")
          if page_count > 10 {
            fail("infinite pagination loop")
          }
        }
        _ => fail("invalid json")
      }
    }
    assert_eq(seen_ids.length(), 8)
    assert_eq(page_count, 3)
    assert_true(seen_ids.contains("parcel:pcl_demo_01"))
    assert_true(seen_ids.contains("parcel:pcl_demo_06"))
    assert_true(seen_ids.contains("outbound:out_demo_01"))
    assert_true(seen_ids.contains("outbound:out_demo_02"))

    // 4. Fallback `q` parameter + Accept-Language: en-US produces English tags
    let (en_resp, en_body) = @http.get(
      "\{base}/api/unified-search?q=OUT-2026-0001",
      headers=admin_en,
    )
    assert_eq(en_resp.code, 200)
    let en_txt = en_body.text()
    assert_true(en_txt.contains("\"outbound:out_demo_01\""))
    assert_true(en_txt.contains("\"Outbound\""))
    assert_true(en_txt.contains("\"Dispatched\""))

    // 5. Permission isolation: normal user (emp_1001) ONLY sees own parcel & own outbound
    let (e1_resp, e1_body) = @http.get(
      "\{base}/api/unified-search?term=2026&limit=50",
      headers=emp1,
    )
    assert_eq(e1_resp.code, 200)
    let e1_txt = e1_body.text()
    assert_true(e1_txt.contains("\"parcel:pcl_demo_01\""))
    assert_true(e1_txt.contains("\"outbound:out_demo_01\""))
    assert_false(e1_txt.contains("pcl_demo_02"))
    assert_false(e1_txt.contains("pcl_demo_03"))
    assert_false(e1_txt.contains("pcl_demo_04"))
    assert_false(e1_txt.contains("pcl_demo_05"))
    assert_false(e1_txt.contains("pcl_demo_06"))
    assert_false(e1_txt.contains("out_demo_02"))

    // User with no parcels or outbounds sees 0 hits
    let (e9_resp, e9_body) = @http.get(
      "\{base}/api/unified-search?term=2026",
      headers=emp9,
    )
    assert_eq(e9_resp.code, 200)
    assert_true(e9_body.text().contains("\"entries\":[]"))

    // 6. Owner can search by own pickup code (K8M4P2) without exposing the code in response;
    //    Clerk CANNOT discover another user's parcel by searching pickup code K8M4P2!
    let (own_code_resp, own_code_body) = @http.get(
      "\{base}/api/unified-search?term=K8M4P2",
      headers=emp1,
    )
    assert_eq(own_code_resp.code, 200)
    let own_code_txt = own_code_body.text()
    assert_true(own_code_txt.contains("\"parcel:pcl_demo_01\""))
    assert_false(own_code_txt.contains("K8M4P2"))

    let (clerk_code_resp, clerk_code_body) = @http.get(
      "\{base}/api/unified-search?term=K8M4P2",
      headers=clerk_hq,
    )
    assert_eq(clerk_code_resp.code, 200)
    assert_true(clerk_code_body.text().contains("\"entries\":[]"))

    // 7. Cross-site clerk zero-leak: HQ-A clerk cannot see RD-B parcel (pcl_demo_06 / SF7700112233)
    let (hq_rd_resp, hq_rd_body) = @http.get(
      "\{base}/api/unified-search?term=SF7700112233",
      headers=clerk_hq,
    )
    assert_eq(hq_rd_resp.code, 200)
    assert_true(hq_rd_body.text().contains("\"entries\":[]"))

    // HQ-A clerk CAN search depot 1 items by shelf code (V-01 -> pcl_demo_03)
    let (hq_v_resp, hq_v_body) = @http.get(
      "\{base}/api/unified-search?term=V-01",
      headers=clerk_hq,
    )
    assert_eq(hq_v_resp.code, 200)
    assert_true(hq_v_body.text().contains("\"parcel:pcl_demo_03\""))

    // 8. Active delegated proxy grant is searchable by delegate (emp_1003), disappears after revoke
    let emp1_post_hdr : Map[@http.CaseInsensitiveString, String] = Map([])
    emp1_post_hdr[@http.CaseInsensitiveString("Authorization")] = "Bearer emp_1001_tok"
    emp1_post_hdr[@http.CaseInsensitiveString("Content-Type")] = "application/json"
    let (gr_resp, gr_body) = @http.post(
      "\{base}/api/parcels/pcl_demo_01/grants",
      "{\"delegate_userid\":1003,\"delegate_name\":\"林致远\",\"ttl_hours\":12}",
      headers=emp1_post_hdr,
    )
    assert_eq(gr_resp.code, 201)
    let (grant_id, short_code) = match @json.parse(gr_body.text()) {
      Object(m) => (
        @mailroom_server.json_str(m, "id", ""),
        @mailroom_server.json_str(m, "short_code", ""),
      )
      _ => ("", "")
    }
    let (del_resp, del_body) = @http.get(
      "\{base}/api/unified-search?term=\{short_code}",
      headers=emp3,
    )
    assert_eq(del_resp.code, 200)
    assert_true(del_body.text().contains("\"grant:\{grant_id}\""))

    let (rev_resp, _) = @http.post(
      "\{base}/api/grants/\{grant_id}/revoke",
      "{\"reason\":\"取消代领\"}",
      headers=emp1_post_hdr,
    )
    assert_eq(rev_resp.code, 200)
    let (del_after_resp, del_after_body) = @http.get(
      "\{base}/api/unified-search?term=\{short_code}",
      headers=emp3,
    )
    assert_eq(del_after_resp.code, 200)
    assert_true(del_after_body.text().contains("\"entries\":[]"))
  })
}
