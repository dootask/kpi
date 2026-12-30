///|
/// Automated invariant & PRD acceptance test suite for Customer Loyalty backend.

///|
fn test_admin() -> @loyalty_server.AuthUser {
  {
    userid: 1,
    nickname: "林管理员",
    email: "admin@example.com",
    avatar: "",
    is_admin: true,
    is_ops: true,
    is_approver: true,
    is_auditor: true,
    can_export_unmasked: true,
    token: "test-token",
  }
}

///|
test "seed data matches PRD M-TH-000728, ORD-260506-1028, C-50OFF-2606 and balance conservation" {
  let store = @loyalty_server.Store::open(":memory:", skip_seed=false)
  defer store.close()

  let mem = store.get_member("M-TH-000728")
  assert_eq(mem.tier_code, "gold")
  assert_eq(mem.closing_points, 12500L)

  let bal = store.get_balance(mem.id)
  assert_eq(bal.closing_points, 12500L)
  assert_true(bal.is_conserved())

  let cpn = store.get_coupon("C-50OFF-2606")
  assert_eq(cpn.points_cost, 3000L)
  assert_eq(cpn.expires_at, "2026-06-30")
  assert_eq(cpn.total_stock, cpn.reserved_stock + cpn.redeemed_stock + cpn.remaining_stock)

  let (ledger, _) = store.list_ledger(member_id_or_no="M-TH-000728")
  let mut found_ord = false
  for l in ledger {
    if l.source_id == "ORD-260506-1028" && l.points_delta == 320L {
      found_ord = true
    }
  }
  assert_true(found_ord)
}

///|
test "duplicate earn event is idempotent and conflicting payload is rejected" {
  let store = @loyalty_server.Store::open(":memory:", skip_seed=false)
  defer store.close()
  let actor = test_admin()

  let (l1, b1, rep1) = store.post_earn_event(
    "M-TH-000728",
    "pos",
    "ORD-260507-9001",
    "1",
    40000L, // ¥400 * 1.25x gold = 500 pts
    actor,
  )
  assert_false(rep1)
  assert_eq(l1.points_delta, 500L)
  assert_eq(b1.closing_points, 13000L)
  assert_true(b1.is_conserved())

  // Replay exact same order -> recorded only ONCE
  let (l2, b2, rep2) = store.post_earn_event(
    "M-TH-000728",
    "pos",
    "ORD-260507-9001",
    "1",
    40000L,
    actor,
  )
  assert_true(rep2)
  assert_eq(l2.id, l1.id)
  assert_eq(b2.closing_points, 13000L)

  // Conflicting payload for same source key -> 409 Conflict
  let mut conflicted = false
  try {
    let _ = store.post_earn_event(
      "M-TH-000728",
      "pos",
      "ORD-260507-9001",
      "1",
      80000L,
      actor,
    )
  } catch {
    @plugin_kit.Conflict(_, _) => conflicted = true
    _ => ()
  }
  assert_true(conflicted)
}

///|
test "refund reversal generates linked counter-entry and preserves balance conservation" {
  let store = @loyalty_server.Store::open(":memory:", skip_seed=false)
  defer store.close()
  let actor = test_admin()

  let (rev, bal, rep) = store.post_reverse_event(
    "M-TH-000728",
    "pos",
    "ORD-260506-1028",
    "refund-1",
    points_to_reverse=320L,
    "客户全额退货冲正",
    actor,
  )
  assert_false(rep)
  assert_eq(rev.entry_type, "reverse_out")
  assert_eq(rev.points_delta, -320L)
  assert_eq(bal.closing_points, 12180L)
  assert_eq(bal.reversed_out_points, 320L)
  assert_true(bal.is_conserved())
}

///|
test "atomic coupon redemption deducts points and stock together and rolls back on failure" {
  let store = @loyalty_server.Store::open(":memory:", skip_seed=false)
  defer store.close()
  let actor = test_admin()

  let before_cpn = store.get_coupon("C-50OFF-2606")
  let (red, bal, after_cpn) = store.create_redemption(
    "M-TH-000728",
    "C-50OFF-2606",
    1,
    "idem-red-test-1",
    actor,
  )
  assert_eq(red.points_spent, 3000L)
  assert_eq(bal.closing_points, 9500L)
  assert_true(bal.is_conserved())
  assert_eq(after_cpn.remaining_stock, before_cpn.remaining_stock - 1)
  assert_eq(after_cpn.redeemed_stock, before_cpn.redeemed_stock + 1)

  // Attempting to redeem by frozen member fails with zero mutation
  let mut blocked = false
  try {
    let _ = store.create_redemption(
      "M-GZ-001388",
      "C-50OFF-2606",
      1,
      "idem-red-frozen",
      actor,
    )
  } catch {
    @plugin_kit.Conflict("MEMBER_FROZEN", _) => blocked = true
    _ => ()
  }
  assert_true(blocked)
  assert_eq(store.get_coupon("C-50OFF-2606").remaining_stock, after_cpn.remaining_stock)
  assert_eq(store.get_balance("mem-1388").closing_points, 6180L)
}

///|
test "manual adjustment does not affect balance until approved" {
  let store = @loyalty_server.Store::open(":memory:", skip_seed=false)
  defer store.close()
  let actor = test_admin()

  let bal_before = store.get_balance("mem-728").closing_points
  let adj = store.create_adjustment(
    "M-TH-000728",
    450L,
    "门店活动补发测试",
    "CS-TEST-001",
    1,
    "林管理员",
    actor,
  )
  assert_eq(adj.status, "pending_approval")
  // Balance must be unchanged before approval
  assert_eq(store.get_balance("mem-728").closing_points, bal_before)

  // Now approve -> balance increases atomically
  let (approved, bal_after) = store.approve_adjustment(adj.id, "核实无误同意补发", actor)
  assert_eq(approved.status, "approved")
  assert_eq(bal_after.closing_points, bal_before + 450L)
  assert_true(bal_after.is_conserved())
}

///|
test "nightly expiry job is idempotent even across restarts with new run_key" {
  let store = @loyalty_server.Store::open(":memory:", skip_seed=false)
  defer store.close()
  let actor = test_admin()

  // Seed M-BJ-000512 has 260 pts expiring 2026-04-30 (balance 1260)
  let run1 = store.run_expiry_job("2026-05-06", "nightly-2026-05-06-run1", actor)
  assert_false(run1.replayed)
  assert_eq(run1.total_expired_points, 260L)
  let bal1 = store.get_balance("mem-512")
  assert_eq(bal1.closing_points, 1000L)
  assert_eq(bal1.expired_points, 260L)
  assert_true(bal1.is_conserved())

  // Re-run with same run_key -> replayed, 0 extra deductions
  let run2 = store.run_expiry_job("2026-05-06", "nightly-2026-05-06-run1", actor)
  assert_true(run2.replayed)
  assert_eq(store.get_balance("mem-512").closing_points, 1000L)

  // Simulate process restart with a DIFFERENT run_key -> still 0 extra deductions!
  let run3 = store.run_expiry_job("2026-05-06", "nightly-2026-05-06-after-restart", actor)
  assert_false(run3.replayed)
  assert_eq(run3.total_expired_points, 0L)
  assert_eq(store.get_balance("mem-512").closing_points, 1000L)
}

///|
test "consent withdrawal masks profile and blocks earning; csv neutralizes formula injection" {
  let store = @loyalty_server.Store::open(":memory:", skip_seed=false)
  defer store.close()
  let actor = test_admin()

  let (updated, _) = store.update_consent(
    "M-TH-000728",
    "loyalty_program",
    "withdrawn",
    "小程序隐私中心",
    "客户要求撤回同意",
    actor,
  )
  assert_false(updated.consent_loyalty)
  let mut blocked = false
  try {
    let _ = store.post_earn_event(
      "M-TH-000728",
      "pos",
      "ORD-BLOCKED-1",
      "1",
      10000L,
      actor,
    )
  } catch {
    @plugin_kit.Conflict("CONSENT_WITHDRAWN", _) => blocked = true
    _ => ()
  }
  assert_true(blocked)

  // Formula injection protection check
  assert_eq(@loyalty_server.csv_safe_cell("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0")
  assert_eq(@loyalty_server.csv_safe_cell("+SUM(A1:A2)"), "'+SUM(A1:A2)")
  assert_eq(@loyalty_server.csv_safe_cell("@IMPORTXML()"), "'@IMPORTXML()")
  assert_eq(@loyalty_server.csv_safe_cell("M-TH-000728"), "M-TH-000728")
}
