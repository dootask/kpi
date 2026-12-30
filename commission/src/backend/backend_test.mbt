///|
/// Automated unit and release-blocking tests for Sales Commission backend.

///|
fn make_admin_user() -> @commission_server.AuthUser {
  {
    userid: 1,
    nickname: "管理员",
    email: "admin@example.com",
    avatar: "",
    is_admin: true,
    is_supervisor: true,
    is_ops: true,
    is_payroll: true,
    is_finance: true,
    token: "tok_admin",
  }
}

///|
fn make_sales_user(uid : Int32, name : String) -> @commission_server.AuthUser {
  {
    userid: uid,
    nickname: name,
    email: "u\{uid}@example.com",
    avatar: "",
    is_admin: false,
    is_supervisor: false,
    is_ops: false,
    is_payroll: false,
    is_finance: false,
    token: "tok_u\{uid}",
  }
}

///|
/// Blocking Case 1:
/// First ¥10,000 @ 5%, excess @ 10%:
/// At ¥12,000 -> progressive = ¥700 (70_000 cents), cliff = ¥1,200 (120_000 cents).
test "blocking: progressive vs cliff tiers at 12,000 RMB" {
  let tiers : Array[@commission_server.PlanTier] = [
    {
      id: "t1",
      plan_id: "p1",
      sort_order: 0,
      min_cents: 0L,
      max_cents: 1_000_000L, // ¥10,000
      rate_bps: 500L, // 5%
      fixed_cents: 0L,
    },
    {
      id: "t2",
      plan_id: "p1",
      sort_order: 1,
      min_cents: 1_000_000L,
      max_cents: -1L,
      rate_bps: 1000L, // 10%
      fixed_cents: 0L,
    },
  ]

  let prog = @commission_server.eval_tier_cumulative(
    1_200_000L,
    "progressive",
    tiers,
  )
  assert_eq(prog.commission_cents, 70_000L) // ¥700.00

  let cliff = @commission_server.eval_tier_cumulative(
    1_200_000L,
    "cliff",
    tiers,
  )
  assert_eq(cliff.commission_cents, 120_000L) // ¥1,200.00

  // Incremental cumulative difference: ¥8,000 then +¥4,000 = ¥12,000
  let p_step1 = @commission_server.compute_incremental_commission(
    0L, 800_000L, "progressive", tiers, 0L, 10_000L, false, true, 5000L, 0L, 10_000L,
  )
  let p_step2 = @commission_server.compute_incremental_commission(
    800_000L, 400_000L, "progressive", tiers, 0L, 10_000L, false, true, 5000L, 0L, 10_000L,
  )
  assert_eq(p_step1.commission_cents, 40_000L) // ¥400
  assert_eq(p_step2.commission_cents, 30_000L) // ¥2000*5% + ¥2000*10% = ¥300
  assert_eq(p_step1.commission_cents + p_step2.commission_cents, 70_000L)

  let c_step1 = @commission_server.compute_incremental_commission(
    0L, 800_000L, "cliff", tiers, 0L, 10_000L, false, true, 5000L, 0L, 10_000L,
  )
  let c_step2 = @commission_server.compute_incremental_commission(
    800_000L, 400_000L, "cliff", tiers, 0L, 10_000L, false, true, 5000L, 0L, 10_000L,
  )
  assert_eq(c_step1.commission_cents, 40_000L) // ¥400
  assert_eq(c_step2.commission_cents, 80_000L) // catch-up to ¥1,200
  assert_eq(c_step1.commission_cents + c_step2.commission_cents, 120_000L)
}

///|
/// Blocking Case 2:
/// 3-way split of 1 cent (3334/3333/3333 bps) via Largest Remainder + fixed user order
/// MUST strictly sum to 1 cent — never losing or creating a cent!
test "blocking: 3-person split of 1 cent sums strictly to 1 cent" {
  let splits : Array[@commission_server.SalesSplit] = [
    { id: "s1", sales_line_id: "l1", user_id: 30, user_name: "C", bps: 3333L, sort_order: 2, is_team_bonus: false },
    { id: "s2", sales_line_id: "l1", user_id: 10, user_name: "A", bps: 3334L, sort_order: 0, is_team_bonus: false },
    { id: "s3", sales_line_id: "l1", user_id: 20, user_name: "B", bps: 3333L, sort_order: 1, is_team_bonus: false },
  ]
  let alloc1 = @commission_server.allocate_by_bps(1L, splits)
  assert_eq(alloc1.length(), 3)
  let mut sum1 : Int64 = 0L
  for a in alloc1 {
    sum1 = sum1 + a.allocated_cents
  }
  assert_eq(sum1, 1L)
  // User 10 (3334 bps) has largest remainder -> gets 1 cent; others get 0
  assert_eq(alloc1[0].user_id, 10)
  assert_eq(alloc1[0].allocated_cents, 1L)
  assert_eq(alloc1[1].allocated_cents, 0L)
  assert_eq(alloc1[2].allocated_cents, 0L)

  // Equal remainder tie-breaking: 2 users 5000/5000 splitting 1 cent -> smaller user_id gets 1
  let tie_splits : Array[@commission_server.SalesSplit] = [
    { id: "t1", sales_line_id: "l2", user_id: 25, user_name: "Bob", bps: 5000L, sort_order: 0, is_team_bonus: false },
    { id: "t2", sales_line_id: "l2", user_id: 12, user_name: "Alice", bps: 5000L, sort_order: 1, is_team_bonus: false },
  ]
  let alloc_tie = @commission_server.allocate_by_bps(1L, tie_splits)
  assert_eq(alloc_tie[0].user_id, 12)
  assert_eq(alloc_tie[0].allocated_cents, 1L)
  assert_eq(alloc_tie[1].user_id, 25)
  assert_eq(alloc_tie[1].allocated_cents, 0L)

  // Invalid bps sum != 10000 MUST be rejected
  let bad_splits : Array[@commission_server.SalesSplit] = [
    { id: "b1", sales_line_id: "l3", user_id: 1, user_name: "A", bps: 5000L, sort_order: 0, is_team_bonus: false },
    { id: "b2", sales_line_id: "l3", user_id: 2, user_name: "B", bps: 4000L, sort_order: 1, is_team_bonus: false },
  ]
  let bad_res : Result[Array[@commission_server.SplitAllocation], @plugin_kit.ApiFail] = try
    Ok(@commission_server.allocate_by_bps(1000L, bad_splits))
  catch {
    e => Err(e)
  }
  assert_true(bad_res is Err(_))

  // Conflicting deal_pool + personalCumulative MUST be rejected
  let dummy_tiers : Array[@commission_server.PlanTier] = [
    { id: "dt1", plan_id: "dp", sort_order: 0, min_cents: 0L, max_cents: -1L, rate_bps: 500L, fixed_cents: 0L },
  ]
  let mix_res : Result[Unit, @plugin_kit.ApiFail] = try
    Ok(
      @commission_server.validate_plan_config(
        "receipt",
        "progressive",
        "deal_pool",
        dummy_tiers,
        10_000L,
        0L,
        0L,
        0L,
        use_personal_cumulative_flag=Some(true),
      ),
    )
  catch {
    e => Err(e)
  }
  assert_true(mix_res is Err(_))
}

///|
/// Blocking Case 3 & 4:
/// - Seeded 1000 RMB order (2026-11 locked) + 100 RMB cross-period refund (2026-12) -> -5 RMB clawback; ¥3 bank fee excluded.
/// - Duplicate refund source_no NEVER triggers a second clawback (via API or CSV).
/// - Over-refund clawback NEVER exceeds original earned commission.
test "blocking: cross-period refund clawback, cap, and duplicate refund dedup" {
  let store = @commission_server.Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = make_admin_user()

  // Verify seeded 2026-11 locked statement for user 1: ¥1,000 * 5% = ¥50.00 (5000 cents)
  let nov_stmt = store.get_statement_by_period_user("2026-11", 1).unwrap()
  assert_eq(nov_stmt.status, "locked")
  assert_eq(nov_stmt.net_payable_cents, 5_000L)

  // Verify seeded 2026-12 cross-period clawback for REF-202612-100 (-¥100 -> -¥5.00 = -500 cents)
  let dec_clawbacks = store.list_earnings(
    period="2026-12",
    user_id=Some(1),
    entry_kind="clawback",
  )
  assert_eq(dec_clawbacks.length(), 1)
  assert_eq(dec_clawbacks[0].commission_cents, -500L)

  // Duplicate refund source_no via API MUST be rejected (Conflict)
  let ord_1000 = store.find_sales_line_by_order("ORD-202611-1000").unwrap()
  let dup_rf : Map[String, Json] = Map([
    ("sourceNo", Json::string("REF-202612-100")),
    ("entryType", Json::string("refund")),
    ("amountCents", Json::number(10000.0)),
    ("occurredDate", Json::string("2026-12-06")),
    ("period", Json::string("2026-12")),
  ])
  let dup_res : Result[@commission_server.ReceiptRecord, @plugin_kit.ApiFail] = try
    Ok(store.add_receipt_or_refund(ord_1000.id, dup_rf, admin))
  catch {
    e => Err(e)
  }
  assert_true(dup_res is Err(_))

  // Duplicate refund via CSV import (with UTF-8 BOM) MUST be skipped and not claw back twice
  let csv_dup = "\u{FEFF}source_no,order_no,entry_type,amount,fee,occurred_date,remark\r\nREF-202612-100,ORD-202611-1000,refund,100.00,0,2026-12-06,重复退款测试\r\n"
  let imp_res = store.import_csv("receipts", csv_dup, false, admin)
  match imp_res {
    Object(m) => {
      assert_eq(@commission_server.json_int(m, "skippedDuplicate", 0), 1)
      assert_eq(@commission_server.json_int(m, "inserted", 0), 0)
    }
    _ => assert_true(false)
  }
  let _ = store.recalculate_period("2026-12", admin)
  let after_dup_cb = store.list_earnings(
    period="2026-12",
    user_id=Some(1),
    entry_kind="clawback",
  )
  assert_eq(after_dup_cb.length(), 1)
  assert_eq(after_dup_cb[0].commission_cents, -500L)

  // Over-refund test: refund ¥2,000 more against ¥1,000 order -> total clawback capped at -¥50.00 (-5000 cents)!
  let over_rf : Map[String, Json] = Map([
    ("sourceNo", Json::string("REF-202612-OVER")),
    ("entryType", Json::string("refund")),
    ("amountCents", Json::number(200000.0)), // ¥2,000
    ("occurredDate", Json::string("2026-12-22")),
    ("period", Json::string("2026-12")),
  ])
  let _ = store.add_receipt_or_refund(ord_1000.id, over_rf, admin)
  let _ = store.recalculate_period("2026-12", admin)
  let all_cb = store.list_earnings(
    period="2026-12",
    user_id=Some(1),
    entry_kind="clawback",
  )
  let mut total_cb : Int64 = 0L
  for c in all_cb {
    total_cb = total_cb + c.commission_cents
  }
  assert_eq(total_cb, -5_000L) // strictly capped at original ¥50.00 earned!
}

///|
/// Blocking Case 5:
/// Modifying a commission plan after locking a statement NEVER changes historical locked results.
test "blocking: modifying plan after lock does not alter historical locked statement" {
  let store = @commission_server.Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = make_admin_user()

  // Confirm 2026-11 is locked at ¥50.00 (5000 cents)
  let before_nov = store.get_statement_by_period_user("2026-11", 1).unwrap()
  assert_eq(before_nov.status, "locked")
  assert_eq(before_nov.net_payable_cents, 5_000L)

  // Find PLAN-STD-2026 and aggressively change Tier 1 rate from 5% to 25%!
  let plans = store.list_plans()
  let mut std_id = ""
  for p in plans {
    if p.code == "PLAN-STD-2026" {
      std_id = p.id
      break
    }
  }
  assert_true(std_id != "")
  let new_tier : Map[String, Json] = Map([
    ("minCents", Json::number(0.0)),
    ("maxCents", Json::number(-1.0)),
    ("rateBps", Json::number(2500.0)), // 25%!
  ])
  let upd_body : Map[String, Json] = Map([
    ("tiers", Json::array([Json::object(new_tier)])),
  ])
  let _ = store.update_plan(std_id, upd_body, admin)

  // Re-run calculation for locked 2026-11
  let _ = store.recalculate_period("2026-11", admin)

  // Historical locked 2026-11 MUST remain strictly unchanged at 5000 cents!
  let after_nov = store.get_statement_by_period_user("2026-11", 1).unwrap()
  assert_eq(after_nov.status, "locked")
  assert_eq(after_nov.net_payable_cents, 5_000L)
  let nov_entries = store.list_earnings(period="2026-11", user_id=Some(1))
  assert_eq(nov_entries.length(), 1)
  assert_eq(nov_entries[0].is_locked, true)
  assert_eq(nov_entries[0].commission_cents, 5_000L)
}

///|
/// Additional verification: skip_seed switch, privacy/self-approval guards, CSV formula-injection guard, and simulation.
test "store: skip_seed, simulation, privacy guards, and CSV formula injection protection" {
  // 1. COMMISSION_SKIP_SEED=true starts empty
  let empty_store = @commission_server.Store::open(":memory:", skip_seed=true)
  defer empty_store.close()
  assert_eq(empty_store.list_plans().length(), 0)
  assert_eq(empty_store.list_sales_lines().length(), 0)

  // 2. Seeded store simulation (Progressive vs Cliff) does not mutate statements
  let store = @commission_server.Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = make_admin_user()
  let plans = store.list_plans()
  let mut prog_id = ""
  let mut cliff_id = ""
  for p in plans {
    if p.code == "PLAN-STD-2026" {
      prog_id = p.id
    }
    if p.code == "PLAN-CLIFF-2026" {
      cliff_id = p.id
    }
  }
  let sim = store.simulate_plan("2026-12", prog_id, cliff_id, admin)
  match sim {
    Object(m) => {
      let total_a = @commission_server.json_int64(m, "totalPlanACents", 0L)
      let total_b = @commission_server.json_int64(m, "totalPlanBCents", 0L)
      assert_true(total_b > total_a) // Cliff pays more above ¥10,000 threshold
    }
    _ => assert_true(false)
  }

  // 3. Privacy & financial control: Sales user 2 cannot confirm user 1's statement
  let u2 = make_sales_user(2, "陈思语")
  let u1_stmt = store.get_statement_by_period_user("2026-12", 1).unwrap()
  let bad_confirm : Result[@commission_server.SettlementStatement, @plugin_kit.ApiFail] = try
    Ok(store.confirm_statement(u1_stmt.id, u2))
  catch {
    e => Err(e)
  }
  assert_true(bad_confirm is Err(_))

  // 4. Formula-injection guard in CSV export
  assert_eq(@commission_server.csv_formula_safe("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0")
  assert_eq(@commission_server.csv_formula_safe("+1234"), "'+1234")
  assert_eq(@commission_server.csv_formula_safe("-50.00", is_numeric=true), "-50.00")
}
