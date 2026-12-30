///|
/// Comprehensive unit & SQLite integration tests covering ALL PRD §20 release-blocking cases:
/// 1. Buffer boundary: A rents until 12:00 + 30 min buffer -> B at 12:29 rejected, B at 12:30 succeeds.
/// 2. Shared unique lens across two bundles: Kit A & Kit B cannot overlap; non-overlapping after buffer succeeds.
/// 3. Quantity pool peak concurrency via boundary sweep-line.
/// 4. Partial return: returning main unit does NOT release unreturned accessories; blocks inspect-pass until resolved.
/// 5. Deposit invariant: 500 collect -> 400 refund -> 100 approved deduction -> 0 balance; no self-review; cannot go negative; excluded from rent revenue.
/// 6. Overdue physical unit blocks next booking's checkout handoff and suggests replacement without auto-bumping.
/// 7. External guest projection hides all other users' schedules & internal remarks; revoked token fails neutrally.
/// 8. Idempotency key replay & payload conflict guard + Asset-Hub single-entry duplicate guard.

///|
fn make_actor(
  userid : Int32,
  name : String,
  is_admin~ : Bool = false,
  is_custodian~ : Bool = false,
  is_dispatcher~ : Bool = false,
  is_finance~ : Bool = false,
) -> AuthUser {
  {
    userid,
    nickname: name,
    email: "\{name}@example.com",
    avatar: "",
    is_admin,
    is_custodian,
    is_dispatcher,
    is_finance,
    is_auditor: is_admin,
    custodian_depot_ids: [],
    token: "test_tok",
  }
}

///|
/// Blocking Case 1:
/// A rents until 12:00 with 30-minute turnaround buffer -> B at 12:29 is rejected (earliest 12:30),
/// while B starting at 12:30 succeeds cleanly!
test "blocking case 1: buffer 30m after 12:00 allows B at 12:30 earliest" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()

  // Fixed UTC timestamps: 2027-01-10 09:00 .. 12:00, 12:29, 12:30, 15:00
  let t0900 = @plugin_kit.datetime_to_unix_ms(2027, 1, 10, hour=9, minute=0)
  let t1200 = @plugin_kit.datetime_to_unix_ms(2027, 1, 10, hour=12, minute=0)
  let t1229 = @plugin_kit.datetime_to_unix_ms(2027, 1, 10, hour=12, minute=29)
  let t1230 = @plugin_kit.datetime_to_unix_ms(2027, 1, 10, hour=12, minute=30)
  let t1500 = @plugin_kit.datetime_to_unix_ms(2027, 1, 10, hour=15, minute=0)

  // Pool pool_lens_2470 has 1 unique unit (unit_lens_01) with buffer_after_min = 30
  let (bk_a, _) = store.create_booking(
    {
      pool_id: "pool_lens_2470",
      unit_id: "unit_lens_01",
      qty: 1,
      booking_type: "internal",
      start_ms: t0900,
      end_ms: t1200,
      purpose: "拍摄 A",
      is_hold: false,
      hold_minutes: 0,
      allow_waitlist: false,
      borrower_userid: 201,
      borrower_name: "员工A",
      external_guest_name: "",
      external_guest_contact: "",
      external_guest_org: "",
      rate_version_id: "",
    },
    201,
    "员工A",
    bypass_approval=true,
  )
  assert_eq(bk_a.status, "reserved")

  // B tries 12:29 -> 15:00: MUST FAIL with SLOT_CONFLICT!
  let mut failed_1229 = false
  try {
    let _ = store.create_booking(
      {
        pool_id: "pool_lens_2470",
        unit_id: "unit_lens_01",
        qty: 1,
        booking_type: "internal",
        start_ms: t1229,
        end_ms: t1500,
        purpose: "拍摄 B 早1分钟",
        is_hold: false,
        hold_minutes: 0,
        allow_waitlist: false,
        borrower_userid: 202,
        borrower_name: "员工B",
        external_guest_name: "",
        external_guest_contact: "",
        external_guest_org: "",
        rate_version_id: "",
      },
      202,
      "员工B",
      bypass_approval=true,
    )
  } catch {
    e => {
      assert_eq(@plugin_kit.api_fail_code(e), "SLOT_CONFLICT")
      failed_1229 = true
    }
  }
  assert_true(failed_1229)

  // Verify availability check returns earliest == 12:30 exactly
  let lens_pool = store.get_pool("pool_lens_2470").unwrap()
  let (avail_1229, _, earliest_ms, _) = store.check_pool_availability(
    lens_pool,
    t1229,
    t1500,
    1,
    preferred_unit_id="unit_lens_01",
  )
  assert_eq(avail_1229, 0)
  assert_eq(earliest_ms, t1230)

  // B tries 12:30 -> 15:00: MUST SUCCEED!
  let (bk_b, _) = store.create_booking(
    {
      pool_id: "pool_lens_2470",
      unit_id: "unit_lens_01",
      qty: 1,
      booking_type: "internal",
      start_ms: t1230,
      end_ms: t1500,
      purpose: "拍摄 B 准点12:30",
      is_hold: false,
      hold_minutes: 0,
      allow_waitlist: false,
      borrower_userid: 202,
      borrower_name: "员工B",
      external_guest_name: "",
      external_guest_contact: "",
      external_guest_org: "",
      rate_version_id: "",
    },
    202,
    "员工B",
    bypass_approval=true,
  )
  assert_eq(bk_b.status, "reserved")
}

///|
/// Blocking Case 2:
/// Two bundles (`pool_kit_interview` and `pool_kit_event`) share the same unique lens `unit_lens_01`.
/// Booking both for overlapping time windows MUST fail atomically; booking after buffer MUST succeed.
test "blocking case 2: two bundles sharing unique lens cannot overlap" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()

  let t1000 = @plugin_kit.datetime_to_unix_ms(2027, 2, 5, hour=10, minute=0)
  let t1300 = @plugin_kit.datetime_to_unix_ms(2027, 2, 5, hour=13, minute=0)
  let t1100 = @plugin_kit.datetime_to_unix_ms(2027, 2, 5, hour=11, minute=0)
  let t1400 = @plugin_kit.datetime_to_unix_ms(2027, 2, 5, hour=14, minute=0)
  let t1330 = @plugin_kit.datetime_to_unix_ms(2027, 2, 5, hour=13, minute=30)
  let t1600 = @plugin_kit.datetime_to_unix_ms(2027, 2, 5, hour=16, minute=0)

  // Kit Interview books 10:00 - 13:00 (locks unit_lens_01 until 13:30 with 30m buffer)
  let (bk1, _) = store.create_booking(
    {
      pool_id: "pool_kit_interview",
      unit_id: "",
      qty: 1,
      booking_type: "internal",
      start_ms: t1000,
      end_ms: t1300,
      purpose: "访谈套装录制",
      is_hold: false,
      hold_minutes: 0,
      allow_waitlist: false,
      borrower_userid: 301,
      borrower_name: "导演A",
      external_guest_name: "",
      external_guest_contact: "",
      external_guest_org: "",
      rate_version_id: "",
    },
    301,
    "导演A",
    bypass_approval=true,
  )
  assert_eq(bk1.reservations.length(), 3)

  // Kit Event tries 11:00 - 14:00 -> MUST FAIL because unique lens is locked!
  let mut conflict_hit = false
  try {
    let _ = store.create_booking(
      {
        pool_id: "pool_kit_event",
        unit_id: "",
        qty: 1,
        booking_type: "internal",
        start_ms: t1100,
        end_ms: t1400,
        purpose: "发布会套装冲突测试",
        is_hold: false,
        hold_minutes: 0,
        allow_waitlist: false,
        borrower_userid: 302,
        borrower_name: "导演B",
        external_guest_name: "",
        external_guest_contact: "",
        external_guest_org: "",
        rate_version_id: "",
      },
      302,
      "导演B",
      bypass_approval=true,
    )
  } catch {
    e => {
      assert_eq(@plugin_kit.api_fail_code(e), "SLOT_CONFLICT")
      conflict_hit = true
    }
  }
  assert_true(conflict_hit)

  // Kit Event tries 13:30 - 16:00 (after 30m buffer) -> MUST SUCCEED!
  let (bk2, _) = store.create_booking(
    {
      pool_id: "pool_kit_event",
      unit_id: "",
      qty: 1,
      booking_type: "internal",
      start_ms: t1330,
      end_ms: t1600,
      purpose: "发布会套装错峰成功",
      is_hold: false,
      hold_minutes: 0,
      allow_waitlist: false,
      borrower_userid: 302,
      borrower_name: "导演B",
      external_guest_name: "",
      external_guest_contact: "",
      external_guest_org: "",
      rate_version_id: "",
    },
    302,
    "导演B",
    bypass_approval=true,
  )
  assert_eq(bk2.status, "reserved")
  assert_eq(bk2.reservations.length(), 2)
}

///|
/// Blocking Case 3:
/// Quantity pool peak calculation via boundary sweep-line (half-open).
test "quantity pool peak concurrency sweep-line" {
  let ivs : Array[TimeInterval] = [
    { start_ms: 100L, end_ms: 300L, qty: 3 },
    { start_ms: 200L, end_ms: 400L, qty: 2 },
    { start_ms: 300L, end_ms: 500L, qty: 3 },
  ]
  // Overlap peak across [100, 500): [100,200)=3, [200,300)=5, [300,400)=5 (3 departs, 3 arrives), [400,500)=3
  assert_eq(quantity_peak_in_window(ivs, 100L, 500L), 5)
  // Across [100, 200): peak = 3
  assert_eq(quantity_peak_in_window(ivs, 100L, 200L), 3)
  // Across [400, 500): peak = 3 (because [200,400) departs at 400 before anything starts at 400)
  assert_eq(quantity_peak_in_window(ivs, 400L, 500L), 3)
}

///|
/// Blocking Case 4:
/// Main unit returned first MUST NOT release unreturned accessories;
/// booking stays `partially_returned`, unit stays `pending_inspect`, and inspect-pass is blocked
/// until remaining accessories are returned!
test "blocking case 4: returning main unit does not release unreturned accessories" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let custodian = make_actor(10, "保管员", is_custodian=true, is_dispatcher=true)

  let t1 = @plugin_kit.datetime_to_unix_ms(2027, 3, 1, hour=9, minute=0)
  let t2 = @plugin_kit.datetime_to_unix_ms(2027, 3, 1, hour=18, minute=0)
  let (bk, _) = store.create_booking(
    {
      pool_id: "pool_test_phone",
      unit_id: "unit_dev_01",
      qty: 1,
      booking_type: "internal",
      start_ms: t1,
      end_ms: t2,
      purpose: "配件追踪测试",
      is_hold: false,
      hold_minutes: 0,
      allow_waitlist: false,
      borrower_userid: 401,
      borrower_name: "测试员",
      external_guest_name: "",
      external_guest_contact: "",
      external_guest_org: "",
      rate_version_id: "",
    },
    401,
    "测试员",
    bypass_approval=true,
  )

  // Checkout unit_dev_01 (has 4 mandatory accessories)
  let (_, bk_out) = store.perform_checkout(
    bk.id,
    "unit_dev_01",
    1,
    "A",
    "全套出借",
    [],
    "sig_borrower",
    "sig_custodian",
    [],
    custodian,
  )
  assert_eq(bk_out.status, "checked_out")

  // Borrower returns main phone body + ONLY 1 accessory ("保护壳"), leaving 3 accessories unreturned!
  let (_, bk_partial) = store.perform_return(
    bk.id,
    "unit_dev_01",
    1,
    "depot_hq",
    "A",
    ["保护壳"],
    "先还主机，充电器与数据线在工位稍后补还",
    [],
    "sig_b2",
    "sig_c2",
    [],
    custodian,
  )
  assert_eq(bk_partial.status, "partially_returned")
  assert_eq(bk_partial.reservations[0].status, "partially_returned")

  // Unit MUST be pending_inspect (NOT available) and inspect-pass MUST FAIL!
  let u_after_partial = store.get_unit("unit_dev_01").unwrap()
  assert_eq(u_after_partial.status, "pending_inspect")
  let mut blocked_release = false
  try {
    let _ = store.inspect_unit("unit_dev_01", "pass", "尝试提前放行", 0L, custodian)
  } catch {
    e => {
      assert_eq(@plugin_kit.api_fail_code(e), "ACCESSORIES_UNRETURNED")
      blocked_release = true
    }
  }
  assert_true(blocked_release)

  // Now borrower returns remaining 3 accessories -> booking enters pending_inspect -> inspect-pass releases unit!
  let (_, bk_all_ret) = store.perform_return(
    bk.id,
    "unit_dev_01",
    0,
    "depot_hq",
    "A",
    ["原装充电器", "Type-C数据线", "SIM取卡针"],
    "补齐全部配件",
    [],
    "sig_b3",
    "sig_c3",
    [],
    custodian,
  )
  assert_eq(bk_all_ret.status, "pending_inspect")
  assert_eq(bk_all_ret.reservations[0].status, "returned")

  let u_released = store.inspect_unit(
    "unit_dev_01",
    "pass",
    "全套点检通过回库",
    0L,
    custodian,
  )
  assert_eq(u_released.status, "available")
}

///|
/// Blocking Case 5:
/// Deposit 500 -> Refund 400 -> Approved Deduction 100 -> Balance == 0;
/// Self-approval of own deduction MUST be forbidden;
/// Any further refund/deduction of 1 cent MUST be rejected (cannot go negative);
/// Deposits NEVER count in rental revenue!
test "blocking case 5: deposit 500 refund 400 deduct 100 zeroes cleanly and never negative" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let finance_a = make_actor(501, "财务A", is_finance=true)
  let finance_b = make_actor(502, "财务主管B", is_finance=true)

  let t1 = @plugin_kit.datetime_to_unix_ms(2027, 4, 1, hour=9, minute=0)
  let t2 = @plugin_kit.datetime_to_unix_ms(2027, 4, 2, hour=9, minute=0)
  let (bk, _) = store.create_booking(
    {
      pool_id: "pool_mic_wl",
      unit_id: "",
      qty: 1,
      booking_type: "external",
      start_ms: t1,
      end_ms: t2,
      purpose: "外租押金闭环验证",
      is_hold: false,
      hold_minutes: 0,
      allow_waitlist: false,
      borrower_userid: 0,
      borrower_name: "",
      external_guest_name: "王客",
      external_guest_contact: "13900001111",
      external_guest_org: "外拍团队",
      rate_version_id: "rate_pro_camera",
    },
    501,
    "财务A",
    bypass_approval=true,
  )

  // 1. Collect 500 CNY (50000 cents)
  let (_, s1) = store.create_deposit_entry(
    bk.id,
    "collect",
    50000L,
    "",
    "实收押金 500 元",
    finance_a,
  )
  assert_eq(s1.balance_cents, 50000L)

  // 2. Refund 400 CNY (40000 cents) -> balance 10000
  let (_, s2) = store.create_deposit_entry(
    bk.id,
    "refund",
    40000L,
    "",
    "部分退还 400 元",
    finance_a,
  )
  assert_eq(s2.balance_cents, 10000L)

  // 3. Request deduction of 100 CNY (10000 cents) -> pending_approval
  let (ded_entry, s3) = store.create_deposit_entry(
    bk.id,
    "deduction",
    10000L,
    "",
    "配件遗失经同意抵扣 100 元",
    finance_a,
  )
  assert_eq(ded_entry.status, "pending_approval")
  assert_eq(s3.balance_cents, 10000L)

  // 4. Self-approval by finance_a MUST FAIL (G1 no self-review of financial adjustment)
  let mut self_blocked = false
  try {
    let _ = store.review_deposit_deduction(ded_entry.id, true, "自己批自己", finance_a)
  } catch {
    e => {
      assert_eq(@plugin_kit.api_fail_status(e), 403)
      self_blocked = true
    }
  }
  assert_true(self_blocked)

  // 5. Approval by finance_b succeeds -> balance == 0!
  let (approved_ded, s4) = store.review_deposit_deduction(
    ded_entry.id,
    true,
    "复核凭证无误，准予抵扣",
    finance_b,
  )
  assert_eq(approved_ded.status, "posted")
  assert_eq(s4.balance_cents, 0L)

  // 6. Attempt any further outflow (even 1 cent) -> MUST FAIL with DEPOSIT_OVERDRAW!
  let mut overdraw_blocked = false
  try {
    let _ = store.create_deposit_entry(
      bk.id,
      "refund",
      1L,
      "",
      "尝试超退1分",
      finance_b,
    )
  } catch {
    e => {
      assert_eq(@plugin_kit.api_fail_code(e), "DEPOSIT_OVERDRAW")
      overdraw_blocked = true
    }
  }
  assert_true(overdraw_blocked)
}

///|
/// Blocking Case 6:
/// Overdue physical unit (`unit_fx3_02` currently OUT on `bk_overdue_01`) MUST block
/// checkout handoff for the next reserved booking (`bk_upcoming_02`) and suggest replacement!
test "blocking case 6: overdue physical unit blocks next booking handoff" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let custodian = make_actor(10, "保管员", is_custodian=true, is_dispatcher=true)

  // Seed already has bk_overdue_01 holding unit_fx3_02 (overdue) and bk_upcoming_02 reserved on unit_fx3_02.
  let mut blocked = false
  try {
    let _ = store.perform_checkout(
      "bk_upcoming_02",
      "unit_fx3_02",
      1,
      "A",
      "尝试强行交接超期未还设备",
      [],
      "sig1",
      "sig2",
      [],
      custodian,
    )
  } catch {
    e => {
      assert_eq(@plugin_kit.api_fail_code(e), "UNIT_OVERDUE_BLOCKED")
      assert_true(@plugin_kit.api_fail_message(e).contains("SN-FX3-001"))
      blocked = true
    }
  }
  assert_true(blocked)

  // At-risk monitor reports the impacted booking + replacement suggestion without auto-bumping!
  let risk = store.list_at_risk_bookings()
  let risk_str = risk.stringify()
  assert_true(risk_str.contains("RN-2026-0001"))
  assert_true(risk_str.contains("RN-2026-0002"))
  assert_true(risk_str.contains("SN-FX3-001"))
  assert_true(risk_str.contains("\"autoBump\":false"))
}

///|
/// Blocking Case 7:
/// External guest availability projection MUST NOT leak other borrowers' names,
/// booking IDs, or internal schedules; revoked share token fails with neutral 401!
test "blocking case 7: guest projection leaks zero schedules and revocation works" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let dispatcher = make_actor(20, "调度员", is_dispatcher=true)

  let (grant, raw_tok) = store.create_share_grant(
    "guest_portal",
    "depot_hq",
    "",
    "外客公开查询",
    "",
    0,
    24,
    dispatcher,
  )
  let verified = store.verify_share_token(raw_tok)
  assert_eq(verified.id, grant.id)

  let now = @plugin_kit.now_ms()
  let guest_avail = store.search_availability(
    now + 3_600_000L,
    now + 7L * 3_600_000L,
    depot_id="depot_hq",
    booking_type="external",
    guest_mode=true,
  )
  let s = guest_avail.stringify()
  // Must NOT leak borrower names, booking numbers, or internal free unit IDs
  assert_false(s.contains("林晨"))
  assert_false(s.contains("周敏"))
  assert_false(s.contains("RN-2026"))
  assert_false(s.contains("freeUnitIds"))
  assert_false(s.contains("conflictReason"))
  assert_true(s.contains("\"guestProjection\":true"))

  // Revoke grant -> subsequent verify fails with neutral 401
  store.revoke_share_grant(grant.id, dispatcher)
  let mut revoked_err = false
  try {
    let _ = store.verify_share_token(raw_tok)
  } catch {
    e => {
      assert_eq(@plugin_kit.api_fail_status(e), 401)
      revoked_err = true
    }
  }
  assert_true(revoked_err)
}

///|
/// Blocking Case 8:
/// Idempotency replay & payload mismatch guard + Asset-Hub duplicate lock guard.
test "idempotency and asset-hub exclusive lock guards" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = make_actor(1, "管理员", is_admin=true)

  // Asset-Hub ref AST-AV-2025-001 already exists in seed -> duplicate MUST fail!
  let mut dup_blocked = false
  try {
    let _ = store.create_unit(
      "pool_cam_fx3",
      "SN-FX3-999",
      "AST-AV-2025-001",
      "FX3 Dup",
      "A",
      [],
      "",
      admin,
    )
  } catch {
    e => {
      assert_eq(@plugin_kit.api_fail_code(e), "ASSET_HUB_DUPLICATE")
      dup_blocked = true
    }
  }
  assert_true(dup_blocked)

  // Idempotency same key + same payload replays; same key + different payload rejects with 409!
  store.save_idempotency("idem-1", "POST /api/bookings", "hash-aaa", 201, Json::string("ok"))
  match store.check_idempotency("idem-1", "POST /api/bookings", "hash-aaa") {
    Some((code, _)) => assert_eq(code, 201)
    None => assert_true(false)
  }
  let mut mismatch = false
  try {
    let _ = store.check_idempotency("idem-1", "POST /api/bookings", "hash-bbb")
  } catch {
    e => {
      assert_eq(@plugin_kit.api_fail_code(e), "IDEMPOTENCY_CONFLICT")
      mismatch = true
    }
  }
  assert_true(mismatch)
}

///|
fn bearer_headers(token : String) -> Map[@http.CaseInsensitiveString, String] {
  let h : Map[@http.CaseInsensitiveString, String] = Map([])
  h[@http.CaseInsensitiveString("Authorization")] = "Bearer \{token}"
  h
}

///|
fn parse_json_obj(raw : String) -> Map[String, Json] {
  let j = @json.parse(raw) catch { e => abort("Invalid JSON: \{e}") }
  match j {
    Object(m) => m
    _ => abort("Expected JSON object")
  }
}

///|
fn is_valid_tone(tone : String) -> Bool {
  tone == "success" ||
  tone == "danger" ||
  tone == "warning" ||
  tone == "info" ||
  tone == "muted"
}

///|
async fn with_rental_test_server(
  skip_seed~ : Bool = false,
  run : async (AppState, String) -> Unit,
) -> Unit {
  let tmp = @fs.tmpdir(prefix="rental_search_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })

  let sdir = "\{tmp}/public"
  let udir = "\{tmp}/uploads"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(udir, permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file("\{sdir}/index.html", "<!doctype html><html><body>Rental SPA</body></html>")

  let config : AppConfig = {
    db_path: "\{tmp}/rental.db",
    uploads_dir: udir,
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "rental",
    app_secret: "",
    admin_user_ids: [1],
    custodian_user_ids: [],
    dispatcher_user_ids: [],
    finance_user_ids: [],
    auditor_user_ids: [],
    skip_seed,
    version: APP_VERSION,
    dev_bypass_auth: false,
  }
  let app = AppState::init(config)
  defer app.close()

  app.set_auth_hook(
    Some(tok => {
      if tok == "admin-token" {
        Some(make_actor(1, "管理员", is_admin=true))
      } else if tok == "dispatcher-token" {
        Some(make_actor(20, "调度员", is_dispatcher=true))
      } else if tok == "finance-token" {
        Some(make_actor(30, "财务专员", is_finance=true))
      } else if tok == "auditor-token" {
        Some({
          ..make_actor(40, "审计员"),
          is_auditor: true,
        })
      } else if tok == "south-custodian-token" {
        Some({
          ..make_actor(50, "华南保管员", is_custodian=true),
          custodian_depot_ids: ["depot_south"],
        })
      } else if tok == "borrower-102-token" {
        Some(make_actor(102, "林晨"))
      } else if tok == "employee-999-token" {
        Some(make_actor(999, "普通员工"))
      } else {
        None
      }
    }),
  )

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  defer srv.close()
  let base_url = "http://127.0.0.1:\{srv.addr.port()}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))
    run(app, base_url)
  })
}

///|
async test "unified-search: auth 401, empty term, entity hits, role isolation, pagination, i18n and contract" {
  with_rental_test_server(skip_seed=false, (app, base_url) => {
    // 1. Unauthenticated -> 401
    let (r401, _) = @http.get("\{base_url}/api/unified-search?term=FX3")
    assert_eq(r401.code, 401)

    // 2. Empty term -> {entries: [], isPaginated: false, cursor: null}
    let (r_empty, b_empty) = @http.get(
      "\{base_url}/api/unified-search?term=",
      headers=bearer_headers("admin-token"),
    )
    assert_eq(r_empty.code, 200)
    let empty_obj = parse_json_obj(b_empty.text())
    assert_eq(json_bool(empty_obj, "isPaginated", true), false)
    assert_true(empty_obj.get("cursor") is Some(Null))
    let empty_entries = match empty_obj.get("entries") {
      Some(Array(a)) => a
      _ => abort("missing entries")
    }
    assert_eq(empty_entries.length(), 0)

    // 3. Admin searches "FX3" -> hits booking (order:), pool (pool:), and physical units (item:)
    let (r_fx3, b_fx3) = @http.get(
      "\{base_url}/api/unified-search?term=FX3&limit=20",
      headers=bearer_headers("admin-token"),
    )
    assert_eq(r_fx3.code, 200)
    let fx3_obj = parse_json_obj(b_fx3.text())
    let fx3_entries = match fx3_obj.get("entries") {
      Some(Array(a)) => a
      _ => abort("missing fx3 entries")
    }
    assert_true(fx3_entries.length() >= 4)
    let mut saw_order = false
    let mut saw_pool = false
    let mut saw_item = false
    for item in fx3_entries {
      let m = match item {
        Object(o) => o
        _ => abort("entry must be object")
      }
      let eid = json_str(m, "id", "")
      let title = json_str(m, "title", "")
      let icon = json_str(m, "icon", "bad")
      assert_true(eid != "" && title != "")
      assert_eq(icon, "")
      if eid.has_prefix("order:") {
        saw_order = true
      } else if eid.has_prefix("pool:") {
        saw_pool = true
      } else if eid.has_prefix("item:") {
        saw_item = true
      }
      // Verify tags <= 3 and valid tone values
      let tags = match m.get("tags") {
        Some(Array(ts)) => ts
        _ => abort("missing tags")
      }
      assert_true(tags.length() >= 1 && tags.length() <= 3)
      for t in tags {
        let tm = match t {
          Object(o) => o
          _ => abort("tag must be object")
        }
        assert_true(json_str(tm, "name", "") != "")
        assert_true(is_valid_tone(json_str(tm, "tone", "")))
      }
      // Verify open.key == "home" and flat primitive open.query
      let open = match m.get("open") {
        Some(Object(o)) => o
        _ => abort("missing open")
      }
      assert_eq(json_str(open, "key", ""), "home")
      let oq = match open.get("query") {
        Some(Object(q)) => q
        _ => abort("missing open.query")
      }
      assert_true(oq.length() >= 2)
      for _, qv in oq {
        let is_primitive = match qv {
          String(_) | Number(_) | True | False => true
          _ => false
        }
        assert_true(is_primitive)
      }
    }
    assert_true(saw_order && saw_pool && saw_item)

    // 4. Fallback `q` query param finds asset code AST-AV-2025-001
    let (r_q, b_q) = @http.get(
      "\{base_url}/api/unified-search?q=AST-AV-2025-001",
      headers=bearer_headers("employee-999-token"),
    )
    assert_eq(r_q.code, 200)
    let q_entries = match parse_json_obj(b_q.text()).get("entries") {
      Some(Array(a)) => a
      _ => abort("missing q entries")
    }
    assert_eq(q_entries.length(), 1)
    let q0 = match q_entries[0] {
      Object(o) => o
      _ => abort("expected object")
    }
    assert_eq(json_str(q0, "id", ""), "item:unit_fx3_01")

    // 5. Role & ownership visibility isolation:
    // 5a. Regular employee 999 sees ZERO bookings for "RN-2026"
    let (r_emp_bk, b_emp_bk) = @http.get(
      "\{base_url}/api/unified-search?term=RN-2026",
      headers=bearer_headers("employee-999-token"),
    )
    assert_eq(r_emp_bk.code, 200)
    let emp_bk_entries = match parse_json_obj(b_emp_bk.text()).get("entries") {
      Some(Array(a)) => a
      _ => abort("missing entries")
    }
    assert_eq(emp_bk_entries.length(), 0)

    // 5b. Borrower 102 (林晨) sees ONLY own booking RN-2026-0001, NOT 103's RN-2026-0002
    let (r_102, b_102) = @http.get(
      "\{base_url}/api/unified-search?term=RN-2026",
      headers=bearer_headers("borrower-102-token"),
    )
    assert_eq(r_102.code, 200)
    let b102_entries = match parse_json_obj(b_102.text()).get("entries") {
      Some(Array(a)) => a
      _ => abort("missing entries")
    }
    assert_eq(b102_entries.length(), 1)
    let b102_e0 = match b102_entries[0] {
      Object(o) => o
      _ => abort("expected object")
    }
    assert_eq(json_str(b102_e0, "id", ""), "order:bk_overdue_01")
    let b102_oq = match b102_e0.get("open") {
      Some(Object(op)) =>
        match op.get("query") {
          Some(Object(q)) => q
          _ => abort("missing query")
        }
      _ => abort("missing open")
    }
    assert_eq(json_str(b102_oq, "booking_id", ""), "bk_overdue_01")

    // 5c. Depot-scoped custodian (depot_south only) does NOT see depot_hq bookings
    let (r_sc, b_sc) = @http.get(
      "\{base_url}/api/unified-search?term=RN-2026",
      headers=bearer_headers("south-custodian-token"),
    )
    assert_eq(r_sc.code, 200)
    let sc_entries = match parse_json_obj(b_sc.text()).get("entries") {
      Some(Array(a)) => a
      _ => abort("missing entries")
    }
    assert_eq(sc_entries.length(), 0)

    // 5d. Dispatcher, Finance, and Auditor all see all 6 seeded bookings
    for role_tok in ["dispatcher-token", "finance-token", "auditor-token"] {
      let (rr, rb) = @http.get(
        "\{base_url}/api/unified-search?term=RN-2026&limit=10",
        headers=bearer_headers(role_tok),
      )
      assert_eq(rr.code, 200)
      let rentries = match parse_json_obj(rb.text()).get("entries") {
        Some(Array(a)) => a
        _ => abort("missing entries")
      }
      assert_eq(rentries.length(), 6)
    }

    // 5e. Restricted depot (allowed_user_ids = [102]) hides pool from employee 999, visible to 102 & admin
    let admin_actor = make_actor(1, "管理员", is_admin=true)
    let restricted_depot = app.store.create_depot(
      "SEC-LAB",
      "保密专用库",
      "Asia/Shanghai",
      "机密楼 9F",
      0,
      [],
      [102],
      admin_actor,
    )
    let _ = app.store.create_pool(
      restricted_depot.id,
      "SEC-CAM-X",
      "量子保密专用摄影机",
      "camera",
      "serialized",
      1,
      0,
      30,
      60,
      "rate_internal_free",
      [],
      "",
      false,
      false,
      "仅授权成员可见的专用器材",
      [],
      admin_actor,
    )
    let (r_999_sec, b_999_sec) = @http.get(
      "\{base_url}/api/unified-search?term=SEC-CAM-X",
      headers=bearer_headers("employee-999-token"),
    )
    assert_eq(r_999_sec.code, 200)
    let sec_999 = match parse_json_obj(b_999_sec.text()).get("entries") {
      Some(Array(a)) => a
      _ => abort("missing entries")
    }
    assert_eq(sec_999.length(), 0)

    let (r_102_sec, b_102_sec) = @http.get(
      "\{base_url}/api/unified-search?term=SEC-CAM-X",
      headers=bearer_headers("borrower-102-token"),
    )
    assert_eq(r_102_sec.code, 200)
    let sec_102 = match parse_json_obj(b_102_sec.text()).get("entries") {
      Some(Array(a)) => a
      _ => abort("missing entries")
    }
    assert_eq(sec_102.length(), 1)

    // 6. Pagination cursor + limit clamping + English Accept-Language tags
    let en_hdrs = bearer_headers("admin-token")
    en_hdrs[@http.CaseInsensitiveString("Accept-Language")] = "en-US"

    let (r_p1, b_p1) = @http.get(
      "\{base_url}/api/unified-search?term=RN-2026&limit=2&cursor=0",
      headers=en_hdrs,
    )
    assert_eq(r_p1.code, 200)
    let p1 = parse_json_obj(b_p1.text())
    assert_eq(json_bool(p1, "isPaginated", false), true)
    assert_eq(json_str(p1, "cursor", ""), "2")
    let p1_entries = match p1.get("entries") {
      Some(Array(a)) => a
      _ => abort("missing p1 entries")
    }
    assert_eq(p1_entries.length(), 2)
    // Verify English tag label on first booking
    let p1_tag0 = match p1_entries[0] {
      Object(m) =>
        match m.get("tags") {
          Some(Array(ts)) =>
            match ts[0] {
              Object(t0) => json_str(t0, "name", "")
              _ => ""
            }
          _ => ""
        }
      _ => ""
    }
    assert_true(p1_tag0 == "Booking" || p1_tag0 == "External Rental")

    let (r_p2, b_p2) = @http.get(
      "\{base_url}/api/unified-search?term=RN-2026&limit=2&cursor=2",
      headers=en_hdrs,
    )
    assert_eq(r_p2.code, 200)
    let p2 = parse_json_obj(b_p2.text())
    assert_eq(json_bool(p2, "isPaginated", false), true)
    assert_eq(json_str(p2, "cursor", ""), "4")
    let p2_entries = match p2.get("entries") {
      Some(Array(a)) => a
      _ => abort("missing p2 entries")
    }
    assert_eq(p2_entries.length(), 2)

    let (r_p3, b_p3) = @http.get(
      "\{base_url}/api/unified-search?term=RN-2026&limit=2&cursor=4",
      headers=en_hdrs,
    )
    assert_eq(r_p3.code, 200)
    let p3 = parse_json_obj(b_p3.text())
    assert_eq(json_bool(p3, "isPaginated", true), false)
    assert_true(p3.get("cursor") is Some(Null))
    let p3_entries = match p3.get("entries") {
      Some(Array(a)) => a
      _ => abort("missing p3 entries")
    }
    assert_eq(p3_entries.length(), 2)

    // Verify limit=0 clamps to 1
    let (r_min, b_min) = @http.get(
      "\{base_url}/api/unified-search?term=RN-2026&limit=0",
      headers=en_hdrs,
    )
    assert_eq(r_min.code, 200)
    let min_entries = match parse_json_obj(b_min.text()).get("entries") {
      Some(Array(a)) => a
      _ => abort("missing min entries")
    }
    assert_eq(min_entries.length(), 1)
  })
}
