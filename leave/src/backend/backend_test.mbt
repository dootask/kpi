///|
/// Comprehensive unit tests, 5 mandatory release-blocking invariant tests,
/// and live HTTP integration tests for Leave Balance (`leave`).

///|
fn make_test_user(
  userid : Int32,
  name : String,
  is_admin~ : Bool = false,
  is_hr~ : Bool = false,
  is_reviewer~ : Bool = false,
  is_manager~ : Bool = false,
) -> @leave_server.AuthUser {
  let roles : Array[String] = ["employee"]
  if is_admin { roles.push("admin") }
  if is_hr { roles.push("hr") }
  if is_reviewer { roles.push("reviewer") }
  if is_manager { roles.push("manager") }
  {
    userid,
    nickname: name,
    email: "\{name}@example.com",
    avatar: "",
    roles,
    managed_dept_ids: [],
    is_admin,
    is_hr,
    is_reviewer,
    is_manager,
    token: "tok_\{userid}",
  }
}

///|
/// BLOCKING CASE #1:
/// Friday afternoon 4h to Monday morning 4h with weekend rest deducts EXACTLY 480 minutes,
/// with day-by-day excluded reasons explicitly listing weekend rest & outside shift segments.
/// Also verifies statutory holidays, comp workdays (调班), overnight shift, and occupied overlap exclusion.
test "blocking #1: Fri PM 4h to Mon AM 4h with weekend rest = 480m + holiday/comp-workday/overnight/overlap" {
  // 2026-06-05 is Friday, 2026-06-06 Sat, 2026-06-07 Sun, 2026-06-08 Mon
  assert_eq(@leave_server.weekday_from_ymd("2026-06-05"), 5)
  assert_eq(@leave_server.weekday_from_ymd("2026-06-06"), 6)
  assert_eq(@leave_server.weekday_from_ymd("2026-06-07"), 7)
  assert_eq(@leave_server.weekday_from_ymd("2026-06-08"), 1)

  let store = @leave_server.Store::open(":memory:", skip_seed=true)
  defer store.close()
  let shift = store.get_shift("standard")
  let empty_overrides : Map[String, @leave_server.CalendarOverride] = Map([])

  // Fri 14:00 (4h PM: 14:00-18:00 = 240m) -> Mon 13:00 (4h AM: 09:00-13:00 = 240m)
  let (total, breakdown) = @leave_server.calculate_leave_breakdown(
    "2026-06-05T14:00",
    "2026-06-08T13:00",
    shift,
    empty_overrides,
    [],
  )
  assert_eq(total, 480)
  assert_eq(breakdown.length(), 4)
  // Day 1: Friday
  assert_eq(breakdown[0].date, "2026-06-05")
  assert_eq(breakdown[0].counted_minutes, 240)
  assert_true(breakdown[0].excluded_reasons.length() >= 1)
  // Day 2: Saturday weekend_rest
  assert_eq(breakdown[1].date, "2026-06-06")
  assert_eq(breakdown[1].counted_minutes, 0)
  assert_eq(breakdown[1].excluded_reasons[0].code, "weekend_rest")
  // Day 3: Sunday weekend_rest
  assert_eq(breakdown[2].date, "2026-06-07")
  assert_eq(breakdown[2].counted_minutes, 0)
  assert_eq(breakdown[2].excluded_reasons[0].code, "weekend_rest")
  // Day 4: Monday
  assert_eq(breakdown[3].date, "2026-06-08")
  assert_eq(breakdown[3].counted_minutes, 240)
  assert_true(breakdown[3].excluded_reasons.length() >= 1)

  // Now add statutory holiday on Monday 2026-06-08 and compensatory workday on Saturday 2026-06-06
  let overrides : Map[String, @leave_server.CalendarOverride] = Map([])
  overrides["2026-06-06"] = {
    id: "ov1",
    calendar_date: "2026-06-06",
    day_type: "workday",
    name: "端午调班",
    shift_code: "",
    source: "test",
    created_at: "",
  }
  overrides["2026-06-08"] = {
    id: "ov2",
    calendar_date: "2026-06-08",
    day_type: "holiday",
    name: "法定假日",
    shift_code: "",
    source: "test",
    created_at: "",
  }
  let (total_ov, bd_ov) = @leave_server.calculate_leave_breakdown(
    "2026-06-05T14:00",
    "2026-06-08T13:00",
    shift,
    overrides,
    [],
  )
  // Fri 240m + Sat (comp workday 480m) + Sun 0m + Mon (holiday 0m) = 720m
  assert_eq(total_ov, 720)
  assert_eq(bd_ov[1].day_type, "comp_workday")
  assert_eq(bd_ov[1].counted_minutes, 480)
  assert_eq(bd_ov[3].day_type, "holiday")
  assert_eq(bd_ov[3].excluded_reasons[0].code, "statutory_holiday")

  // Verify occupied overlap exclusion: if Fri 14:00-16:00 (120m) is already held, do NOT double-count
  let existing_hold : @leave_server.HoldRecord = {
    id: "h_exist",
    userid: 101,
    leave_type_code: "annual",
    source_system: "manual",
    external_id: "",
    external_version: "",
    start_at: "2026-06-05T14:00",
    end_at: "2026-06-05T16:00",
    total_minutes: 120,
    refunded_minutes: 0,
    status: "consumed",
    breakdown_json: "[]",
    reason: "",
    created_by: 101,
    created_at: "",
    updated_at: "",
  }
  let (total_no_dup, bd_dup) = @leave_server.calculate_leave_breakdown(
    "2026-06-05T14:00",
    "2026-06-08T13:00",
    shift,
    empty_overrides,
    [existing_hold],
  )
  assert_eq(total_no_dup, 360)
  assert_true(
    bd_dup[0].excluded_reasons.iter().any(r => r.code == "already_occupied"),
  )

  // Verify overnight shift crossing midnight (22:00-02:00 + 03:00-07:00 = 480m)
  let night_shift = store.get_shift("overnight")
  let (night_total, _) = @leave_server.calculate_leave_breakdown(
    "2026-06-05T22:00",
    "2026-06-06T07:00",
    night_shift,
    empty_overrides,
    [],
  )
  assert_eq(night_total, 480)
}

///|
/// BLOCKING CASE #2:
/// Duplicate approval events with same (source_system, external_id, external_version)
/// are strictly idempotent and deduct balance ONLY ONCE.
/// Out-of-order cancel routes to pending_order; insufficient balance routes to exception without overdraft.
test "blocking #2: idempotent duplicate approve deducts strictly once + exception & pending_order queues" {
  let store = @leave_server.Store::open(":memory:", skip_seed=true)
  defer store.close()
  let now = @plugin_kit.now_iso()

  store.upsert_employee({
    userid: 201,
    employee_no: "E-201",
    name: "张伟",
    avatar: "",
    department_id: 1,
    department_name: "研发部",
    manager_userid: 0,
    hire_date: "2023-01-01",
    probation_end_date: "",
    resign_date: "",
    status: "active",
    shift_code: "standard",
    work_timezone: "Asia/Shanghai",
    created_at: now,
    updated_at: now,
  })
  let acc = store.ensure_account(201, "annual")
  store.insert_grant({
    id: "g_201",
    account_id: acc,
    userid: 201,
    leave_type_code: "annual",
    period_key: "2026",
    source_type: "accrual",
    source_ref: "INIT",
    original_minutes: 960, // 2 days
    used_minutes: 0,
    held_minutes: 0,
    expired_minutes: 0,
    effective_date: "2026-01-01",
    expiry_date: "2026-12-31",
    status: "active",
    policy_version_id: "",
    notes: "",
    created_by: 1,
    created_at: now,
    updated_at: now,
  })

  // First approve event: Fri 14:00 to Mon 13:00 = 480m
  let (ev1, dup1) = store.ingest_source_event(
    "ev_1",
    "approve",
    "APR-2026-001",
    "v1",
    "approve",
    201,
    "E-201",
    "annual",
    "2026-06-05T14:00",
    "2026-06-08T13:00",
    0,
    actor_userid=1,
    as_of="2026-06-01",
  )
  assert_eq(dup1, false)
  assert_eq(ev1.status, "applied")
  assert_eq(ev1.requested_minutes, 480)
  assert_eq(store.compute_available_minutes(201, "annual", "2026-06-01"), 480)

  // Second IDENTICAL approve event -> MUST be idempotent, deduct 0 extra!
  let (ev2, dup2) = store.ingest_source_event(
    "ev_2",
    "approve",
    "APR-2026-001",
    "v1",
    "approve",
    201,
    "E-201",
    "annual",
    "2026-06-05T14:00",
    "2026-06-08T13:00",
    0,
    actor_userid=1,
    as_of="2026-06-01",
  )
  assert_eq(dup2, true)
  assert_eq(ev2.hold_id, ev1.hold_id)
  assert_eq(store.compute_available_minutes(201, "annual", "2026-06-01"), 480)

  // Insufficient balance -> goes to exception queue, does NOT silently overdraft!
  let (ev_over, _) = store.ingest_source_event(
    "ev_3",
    "approve",
    "APR-2026-002",
    "v1",
    "approve",
    201,
    "E-201",
    "annual",
    "2026-06-15T09:00",
    "2026-06-19T18:00",
    0,
    actor_userid=1,
    as_of="2026-06-01",
  )
  assert_eq(ev_over.status, "exception")
  assert_eq(ev_over.exception_code, "INSUFFICIENT_BALANCE")
  assert_eq(store.compute_available_minutes(201, "annual", "2026-06-01"), 480)

  // Out-of-order cancel for unknown external order -> pending_order
  let (ev_ooo, _) = store.ingest_source_event(
    "ev_4",
    "approve",
    "APR-2026-999",
    "v1",
    "cancel",
    201,
    "E-201",
    "annual",
    "2026-06-20T09:00",
    "2026-06-20T18:00",
    0,
    actor_userid=1,
    as_of="2026-06-01",
  )
  assert_eq(ev_ooo.status, "pending_order")
}

///|
/// BLOCKING CASE #3:
/// Refunding a consumed deduction drawn from an earlier-expiring bucket AFTER that bucket's
/// expiry_date MUST NOT extend its expiry or restore available balance — it immediately
/// transitions to `expired_minutes` with ledger entry `refund_expired`.
/// Non-expired buckets restore normally to available balance.
test "blocking #3: FEFO expired bucket refund does NOT extend lifespan (immediately lapses)" {
  let store = @leave_server.Store::open(":memory:", skip_seed=true)
  defer store.close()
  let now = @plugin_kit.now_iso()

  store.upsert_employee({
    userid: 301,
    employee_no: "E-301",
    name: "李敏",
    avatar: "",
    department_id: 1,
    department_name: "运营部",
    manager_userid: 0,
    hire_date: "2022-01-01",
    probation_end_date: "",
    resign_date: "",
    status: "active",
    shift_code: "standard",
    work_timezone: "Asia/Shanghai",
    created_at: now,
    updated_at: now,
  })
  let acc = store.ensure_account(301, "annual")

  // Bucket A: 240m expiring 2026-03-31 (earlier!)
  store.insert_grant({
    id: "g_early",
    account_id: acc,
    userid: 301,
    leave_type_code: "annual",
    period_key: "2025",
    source_type: "carryover",
    source_ref: "CARRY-2025",
    original_minutes: 240,
    used_minutes: 0,
    held_minutes: 0,
    expired_minutes: 0,
    effective_date: "2026-01-01",
    expiry_date: "2026-03-31",
    status: "active",
    policy_version_id: "",
    notes: "结转年假",
    created_by: 1,
    created_at: now,
    updated_at: now,
  })
  // Bucket B: 480m expiring 2026-12-31 (later!)
  store.insert_grant({
    id: "g_late",
    account_id: acc,
    userid: 301,
    leave_type_code: "annual",
    period_key: "2026",
    source_type: "accrual",
    source_ref: "ANN-2026",
    original_minutes: 480,
    used_minutes: 0,
    held_minutes: 0,
    expired_minutes: 0,
    effective_date: "2026-01-01",
    expiry_date: "2026-12-31",
    status: "active",
    policy_version_id: "",
    notes: "当年年假",
    created_by: 1,
    created_at: now,
    updated_at: now,
  })

  // On 2026-03-10, consume 480m -> FEFO takes 240m from g_early + 240m from g_late
  let hold = store.create_hold(
    "h_fefo",
    301,
    "annual",
    "2026-03-16T09:00",
    "2026-03-16T18:00",
    actor_userid=1,
    as_of="2026-03-10",
    auto_consume=true,
  )
  assert_eq(hold.total_minutes, 480)
  assert_eq(store.compute_available_minutes(301, "annual", "2026-03-10"), 240)

  // On 2026-04-15 (AFTER g_early expired on 2026-03-31!), full cancellation refund of 480m:
  // - 240m from g_early -> ALREADY EXPIRED -> MUST become expired_minutes=240, NOT available!
  // - 240m from g_late  -> STILL VALID     -> restored to available (240 + 240 = 480m)!
  let (after_hold, restored, expired) = store.refund_hold(
    "h_fefo",
    0,
    1,
    reason="员工销假",
    as_of="2026-04-15",
  )
  assert_eq(after_hold.status, "refunded")
  assert_eq(expired, 240)
  assert_eq(restored, 240)

  let g_early = store.get_grant("g_early").unwrap()
  assert_eq(g_early.expiry_date, "2026-03-31") // Lifespan NEVER extended
  assert_eq(g_early.expired_minutes, 240)
  assert_eq(g_early.status, "expired")
  assert_eq(g_early.available_minutes("2026-04-15"), 0)

  // Total available on 2026-04-15 is strictly 480m (only g_late), NEVER 720m!
  assert_eq(store.compute_available_minutes(301, "annual", "2026-04-15"), 480)
  let ledger = store.list_ledger(userid=301)
  assert_true(ledger.iter().any(l => l.entry_type == "refund_expired"))
}

///|
/// BLOCKING CASE #4:
/// Switching policy version MUST NOT recalculate already-closed periods;
/// and exception policy priority strictly follows user > department > global.
test "blocking #4: policy switch never recalculates closed period + user>dept>global priority" {
  let store = @leave_server.Store::open(":memory:", skip_seed=true)
  defer store.close()
  let now = @plugin_kit.now_iso()

  store.upsert_employee({
    userid: 401,
    employee_no: "E-401",
    name: "王强",
    avatar: "",
    department_id: 10,
    department_name: "研发部",
    manager_userid: 0,
    hire_date: "2020-01-01",
    probation_end_date: "",
    resign_date: "",
    status: "active",
    shift_code: "standard",
    work_timezone: "Asia/Shanghai",
    created_at: now,
    updated_at: now,
  })
  let acc = store.ensure_account(401, "annual")
  store.insert_grant({
    id: "g_2025_401",
    account_id: acc,
    userid: 401,
    leave_type_code: "annual",
    period_key: "2025",
    source_type: "accrual",
    source_ref: "ANN-2025",
    original_minutes: 2400, // 5 days
    used_minutes: 480,
    held_minutes: 0,
    expired_minutes: 0,
    effective_date: "2025-01-01",
    expiry_date: "2025-12-31",
    status: "active",
    policy_version_id: "pol_v1",
    notes: "",
    created_by: 1,
    created_at: now,
    updated_at: now,
  })

  // Policy v1 (global, carryover cap 960m = 2 days)
  store.upsert_policy({
    id: "pol_v1",
    leave_type_code: "annual",
    version: 1,
    name: "全局年假 v1",
    scope_type: "global",
    scope_target: "",
    cycle_type: "calendar_year",
    accrual_mode: "lump_sum",
    tenure_tiers: [{ min_years: 0, max_years: 99, days: 5.0 }],
    prorate_hire: false,
    prorate_resign: false,
    probation_locked: false,
    carryover_cap_minutes: 960,
    carryover_expiry_days: 90,
    expiry_months: 12,
    comp_off_multiplier: 1.0,
    negative_limit_minutes: 0,
    effective_from: "2025-01-01",
    effective_to: "",
    status: "active",
    notes: "",
    created_by: 1,
    created_at: now,
    updated_at: now,
  })

  // Commit year-end close for period 2025
  let close_run = store.run_year_close(
    "yc_2025",
    "2025",
    leave_type_code="annual",
    commit=true,
    actor_userid=1,
    as_of="2025-12-31",
  )
  assert_eq(close_run.status, "committed")
  assert_eq(close_run.total_carryover_minutes, 960)
  assert_eq(close_run.total_expired_minutes, 960)
  assert_true(store.is_period_closed("2025", "annual"))

  // Snapshot 2025 grant & 2026 carryover before activating v2
  let g_2025_before = store.get_grant("g_2025_401").unwrap()
  let carry_before = store.compute_available_minutes(401, "annual", "2026-01-15")
  assert_eq(carry_before, 960)

  // Create & activate Policy v2 with higher entitlement (15 days) and higher carryover (4800m)
  store.upsert_policy({
    id: "pol_v2",
    leave_type_code: "annual",
    version: 2,
    name: "全局年假 v2",
    scope_type: "global",
    scope_target: "",
    cycle_type: "calendar_year",
    accrual_mode: "lump_sum",
    tenure_tiers: [{ min_years: 0, max_years: 99, days: 15.0 }],
    prorate_hire: false,
    prorate_resign: false,
    probation_locked: false,
    carryover_cap_minutes: 4800,
    carryover_expiry_days: 180,
    expiry_months: 12,
    comp_off_multiplier: 1.0,
    negative_limit_minutes: 0,
    effective_from: "2026-01-01",
    effective_to: "",
    status: "draft",
    notes: "",
    created_by: 1,
    created_at: now,
    updated_at: now,
  })
  let (activated, preserved) = store.activate_policy("pol_v2", 1)
  assert_eq(activated.status, "active")
  assert_true(preserved.contains("2025"))

  // Closed 2025 grant and carryover MUST remain completely unchanged!
  let g_2025_after = store.get_grant("g_2025_401").unwrap()
  assert_eq(g_2025_after.original_minutes, g_2025_before.original_minutes)
  assert_eq(g_2025_after.expired_minutes, g_2025_before.expired_minutes)
  assert_eq(store.compute_available_minutes(401, "annual", "2026-01-15"), 960)

  // Test policy exception priority: user > department > global
  store.upsert_policy({
    id: "pol_dept",
    leave_type_code: "annual",
    version: 1,
    name: "研发部例外",
    scope_type: "department",
    scope_target: "10",
    cycle_type: "calendar_year",
    accrual_mode: "lump_sum",
    tenure_tiers: [{ min_years: 0, max_years: 99, days: 12.0 }],
    prorate_hire: false,
    prorate_resign: false,
    probation_locked: false,
    carryover_cap_minutes: 2400,
    carryover_expiry_days: 90,
    expiry_months: 12,
    comp_off_multiplier: 1.0,
    negative_limit_minutes: 0,
    effective_from: "2026-01-01",
    effective_to: "",
    status: "active",
    notes: "",
    created_by: 1,
    created_at: now,
    updated_at: now,
  })
  let p_dept = @leave_server.resolve_effective_policy(
    store.list_policies(),
    "annual",
    401,
    10,
    "2026-06-01",
  )
  assert_eq(p_dept.unwrap().id, "pol_dept")

  store.upsert_policy({
    id: "pol_user",
    leave_type_code: "annual",
    version: 1,
    name: "个人特批例外",
    scope_type: "user",
    scope_target: "401",
    cycle_type: "calendar_year",
    accrual_mode: "lump_sum",
    tenure_tiers: [{ min_years: 0, max_years: 99, days: 20.0 }],
    prorate_hire: false,
    prorate_resign: false,
    probation_locked: false,
    carryover_cap_minutes: 2400,
    carryover_expiry_days: 90,
    expiry_months: 12,
    comp_off_multiplier: 1.0,
    negative_limit_minutes: 0,
    effective_from: "2026-01-01",
    effective_to: "",
    status: "active",
    notes: "",
    created_by: 1,
    created_at: now,
    updated_at: now,
  })
  let p_user = @leave_server.resolve_effective_policy(
    store.list_policies(),
    "annual",
    401,
    10,
    "2026-06-01",
  )
  assert_eq(p_user.unwrap().id, "pol_user")
}

///|
/// BLOCKING CASE #5:
/// Dual-review balance adjustment strictly forbids initiator from self-reviewing (403),
/// while an independent reviewer can approve and credit the account.
test "blocking #5: dual-review adjustment strictly blocks self-review" {
  let store = @leave_server.Store::open(":memory:", skip_seed=true)
  defer store.close()
  let now = @plugin_kit.now_iso()

  store.insert_adjustment({
    id: "adj_test_1",
    userid: 501,
    leave_type_code: "annual",
    delta_minutes: 480,
    expiry_date: "2026-12-31",
    period_key: "2026",
    reason: "补发入职周年奖励年假",
    status: "pending",
    initiator_userid: 10,
    reviewer_userid: 0,
    review_note: "",
    grant_id: "",
    created_at: now,
    reviewed_at: "",
  })

  // Initiator (userid=10) tries to approve own adjustment -> MUST fail with Forbidden!
  let mut self_review_blocked = false
  try {
    let _ = store.review_adjustment(
      "adj_test_1",
      "approve",
      10,
      review_note="self",
      as_of="2026-06-01",
    )
  } catch {
    @plugin_kit.Forbidden(_) => self_review_blocked = true
    _ => ()
  }
  assert_true(self_review_blocked)

  // Still pending, balance still 0
  assert_eq(store.get_adjustment("adj_test_1").unwrap().status, "pending")
  assert_eq(store.compute_available_minutes(501, "annual", "2026-06-01"), 0)

  // Independent reviewer (userid=20) approves -> succeeds and credits 480m
  let approved = store.review_adjustment(
    "adj_test_1",
    "approve",
    20,
    review_note="核实无误",
    as_of="2026-06-01",
  )
  assert_eq(approved.status, "approved")
  assert_eq(approved.reviewer_userid, 20)
  assert_eq(store.compute_available_minutes(501, "annual", "2026-06-01"), 480)
}

///|
/// End-to-end live HTTP integration test verifying auth, RBAC, all blocking workflows over HTTP,
/// and privacy protection on team calendar (no `reason` leaked).
async test "http integration: full lifecycle, blocking invariants & team calendar privacy" {
  let config : @leave_server.AppConfig = {
    db_path: ":memory:",
    static_dir: "/tmp",
    dootask_server: "http://127.0.0.1:9",
    app_id: "leave",
    app_secret: "",
    admin_user_ids: [1],
    reviewer_user_ids: [2],
    default_timezone: "Asia/Shanghai",
    skip_seed: false,
    version: "0.1.0",
    dev_bypass_auth: false,
  }
  let app = @leave_server.AppState::init(config)
  defer app.close()

  app.set_auth_hook(
    Some(tok => {
      if tok == "hr_token" {
        Some(make_test_user(1, "HRAdmin", is_admin=true, is_hr=true, is_reviewer=true))
      } else if tok == "rev_token" {
        Some(make_test_user(2, "Reviewer", is_reviewer=true))
      } else if tok == "emp_token" {
        Some(make_test_user(1002, "周明远"))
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

    // 1. Health check
    let (h_resp, _) = @http.get("\{base}/api/health")
    assert_eq(h_resp.code, 200)

    // 2. Simulate Fri PM 4h -> Mon AM 4h via HTTP POST /api/simulate
    let emp_hdr : Map[@http.CaseInsensitiveString, String] = Map([])
    emp_hdr[@http.CaseInsensitiveString("Authorization")] = "Bearer emp_token"
    emp_hdr[@http.CaseInsensitiveString("Content-Type")] = "application/json"
    let (sim_resp, sim_body) = @http.post(
      "\{base}/api/simulate",
      "{\"leave_type_code\":\"annual\",\"start_at\":\"2026-06-05T14:00\",\"end_at\":\"2026-06-08T13:00\"}",
      headers=emp_hdr,
    )
    assert_eq(sim_resp.code, 200)
    let sim_json = @json.parse(sim_body.text())
    match sim_json {
      Object(m) => assert_eq(@leave_server.json_int(m, "total_minutes", 0), 480)
      _ => assert_true(false)
    }

    // 3. Employee creates a hold with private reason
    let (hold_resp, hold_body) = @http.post(
      "\{base}/api/holds",
      "{\"leave_type_code\":\"annual\",\"start_at\":\"2026-06-05T14:00\",\"end_at\":\"2026-06-08T13:00\",\"reason\":\"私人就医隐私原因\"}",
      headers=emp_hdr,
    )
    assert_eq(hold_resp.code, 201)
    assert_true(hold_body.text().contains("480"))

    // 4. Team calendar MUST NOT leak private reason!
    let (cal_resp, cal_body) = @http.get(
      "\{base}/api/team/calendar?month=2026-06",
      headers=emp_hdr,
    )
    assert_eq(cal_resp.code, 200)
    assert_false(cal_body.text().contains("私人就医隐私原因"))

    // 5. HR initiates adjustment; HR tries self-review -> HTTP 403; Independent Reviewer -> HTTP 200
    let hr_hdr : Map[@http.CaseInsensitiveString, String] = Map([])
    hr_hdr[@http.CaseInsensitiveString("Authorization")] = "Bearer hr_token"
    hr_hdr[@http.CaseInsensitiveString("Content-Type")] = "application/json"
    let rev_hdr : Map[@http.CaseInsensitiveString, String] = Map([])
    rev_hdr[@http.CaseInsensitiveString("Authorization")] = "Bearer rev_token"
    rev_hdr[@http.CaseInsensitiveString("Content-Type")] = "application/json"
    let (adj_resp, adj_body) = @http.post(
      "\{base}/api/adjustments",
      "{\"userid\":1002,\"leave_type_code\":\"comp_off\",\"delta_minutes\":240,\"reason\":\"加班补录\"}",
      headers=hr_hdr,
    )
    assert_eq(adj_resp.code, 201)
    let adj_id = match @json.parse(adj_body.text()) {
      Object(m) => @leave_server.json_str(m, "id", "")
      _ => ""
    }
    assert_true(adj_id != "")

    // Self-review MUST fail with 403
    let (self_rev_resp, _) = @http.post(
      "\{base}/api/adjustments/\{adj_id}/review",
      "{\"decision\":\"approve\",\"review_note\":\"self\"}",
      headers=hr_hdr,
    )
    assert_eq(self_rev_resp.code, 403)

    // Independent reviewer MUST succeed with 200
    let (ok_rev_resp, _) = @http.post(
      "\{base}/api/adjustments/\{adj_id}/review",
      "{\"decision\":\"approve\",\"review_note\":\"verified\"}",
      headers=rev_hdr,
    )
    assert_eq(ok_rev_resp.code, 200)

    // 6. Duplicate external approve event via HTTP POST /api/source-events -> second call duplicate=true
    let ev_payload = "{\"source_system\":\"approve\",\"external_id\":\"EXT-9001\",\"external_version\":\"v1\",\"event_type\":\"approve\",\"userid\":1003,\"leave_type_code\":\"annual\",\"start_at\":\"2026-06-15T09:00\",\"end_at\":\"2026-06-15T18:00\"}"
    let (e1_resp, e1_body) = @http.post(
      "\{base}/api/source-events",
      ev_payload,
      headers=hr_hdr,
    )
    assert_eq(e1_resp.code, 200)
    assert_true(e1_body.text().contains("\"duplicate\":false"))

    let (e2_resp, e2_body) = @http.post(
      "\{base}/api/source-events",
      ev_payload,
      headers=hr_hdr,
    )
    assert_eq(e2_resp.code, 200)
    assert_true(e2_body.text().contains("\"duplicate\":true"))

    // 7. Concurrent duplicate external approval requests via parallel tasks (overnight shift 22:00-07:00) -> deducts strictly ONCE!
    let conc_payload = "{\"source_system\":\"approve\",\"external_id\":\"EXT-CONC-1\",\"external_version\":\"v1\",\"event_type\":\"approve\",\"userid\":1004,\"leave_type_code\":\"annual\",\"start_at\":\"2026-06-16T22:00\",\"end_at\":\"2026-06-17T07:00\"}"
    let bal_before = app.store.compute_available_minutes(1004, "annual", "2026-06-01")
    @async.with_task_group(cg => {
      let t1 = cg.spawn(() => @http.post("\{base}/api/source-events", conc_payload, headers=hr_hdr))
      let t2 = cg.spawn(() => @http.post("\{base}/api/source-events", conc_payload, headers=hr_hdr))
      let (r1, _) = t1.wait()
      let (r2, _) = t2.wait()
      assert_eq(r1.code, 200)
      assert_eq(r2.code, 200)
    })
    let bal_after = app.store.compute_available_minutes(1004, "annual", "2026-06-01")
    assert_eq(bal_before - bal_after, 480)
  })
}
