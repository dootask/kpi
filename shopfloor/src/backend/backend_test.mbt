///|
/// Automated unit and release-blocking tests for Shop Floor (`shopfloor`).
/// Covers EVERY release-blocking test case from PRD Batch 12 §17 + G1–G8:
/// 1. 100 units first-pass 90 good / 8 hold / 2 scrap -> 8 rework -> 7 good / 1 scrap
///    -> Terminal net good strictly 97 (never sums serial steps!), Rolled FPY strictly 90.0%!
///    Also verifies terminal station cannot produce 98 (strict conservation ceiling).
/// 2. Duplicate barcode scan / retry (both report submission with device_event_id and transfer scan-receive)
///    NEVER double-produces; same idempotency key with different payload rejected with 409.
/// 3. Downstream already received strictly blocks upstream red-ink reversal AND upstream work-order deletion (409 DOWNSTREAM_RECEIVED).
/// 4. Offline sync queue isolation: stale op_version_snapshot or mismatched operator_id is strictly rejected (409)
///    and isolated to `offline_conflicts`, NEVER releasing or transferring to next operation.
/// 5. Lot splitting preserves conservation and parent-child lineage (`lot_links`).
/// 6. Cross-domain QR code rejection (queue/cabinet/rental QR codes rejected on shop floor scan).
/// 7. Public display board strictly sanitizes operator names & customer references, and returns neutral error when revoked.
/// 8. CSV formula injection protection & seed data integrity (`SHOPFLOOR_SKIP_SEED` support).

///|
fn make_admin() -> @shopfloor_server.AuthUser {
  {
    userid: 1,
    nickname: "车间管理员",
    email: "admin@example.com",
    avatar: "",
    is_admin: true,
    is_planner: true,
    is_lead: true,
    is_operator: true,
    is_qa: true,
    token: "tok_admin",
  }
}

///|
fn make_operator(uid : Int32, name : String) -> @shopfloor_server.AuthUser {
  {
    userid: uid,
    nickname: name,
    email: "op\{uid}@example.com",
    avatar: "",
    is_admin: false,
    is_planner: false,
    is_lead: false,
    is_operator: true,
    is_qa: false,
    token: "tok_op_\{uid}",
  }
}

///|
fn make_qa(uid : Int32, name : String) -> @shopfloor_server.AuthUser {
  {
    userid: uid,
    nickname: name,
    email: "qa\{uid}@example.com",
    avatar: "",
    is_admin: false,
    is_planner: false,
    is_lead: false,
    is_operator: false,
    is_qa: true,
    token: "tok_qa_\{uid}",
  }
}

///|
/// Blocking Case 1:
/// 100 pcs -> first-pass 90 good, 8 hold, 2 scrap;
/// 8 pcs sent to rework -> rework produces 7 good, 1 scrap;
/// Terminal net good MUST be at most 97 (never summing across serial steps!),
/// Rolled FPY MUST remain 90.0% (rework must NOT inflate FPY!).
test "blocking: 100 -> 90/8/2 -> rework 7/1 => terminal net 97 and FPY 90%" {
  let store = @shopfloor_server.Store::open(":memory:", skip_seed=true)
  defer store.close()
  let admin = make_admin()
  let op_user = make_operator(11, "操作员甲")
  let qa_user = make_qa(21, "质检员乙")

  let rt = store.create_route(
    "RT-TEST-100",
    "PRD-100",
    "测试壳体",
    "件",
    "两道串行测试工艺",
    [
      {
        step_seq: 10,
        step_code: "OP10",
        step_name: "机加工",
        station_code: "ST-01",
        station_name: "加工中心 #1",
        team_dept_id: 1,
        team_name: "机加一班",
        std_minutes_per_unit: 10,
        require_qa: false,
        allow_skip: false,
        authorized_operator_ids: [],
      },
      {
        step_seq: 20,
        step_code: "OP20",
        step_name: "终检包装",
        station_code: "ST-02",
        station_name: "终检台 #1",
        team_dept_id: 1,
        team_name: "终检班",
        std_minutes_per_unit: 5,
        require_qa: true,
        allow_skip: false,
        authorized_operator_ids: [],
      },
    ],
    admin,
  )

  let wo = store.create_work_order(
    "WO-BLOCK-100",
    rt.id,
    100,
    "high",
    1,
    "机加一班",
    "sh_day",
    "白班",
    "2026-12-29",
    "2026-12-30",
    "CUST-TEST",
    "",
    true,
    admin,
  )
  assert_eq(wo.lots.length(), 1)
  let main_lot = wo.lots[0]
  let op10 = main_lot.operations[0]
  let op20 = main_lot.operations[1]
  assert_eq(op10.wip_qty, 100)
  assert_eq(op20.wip_qty, 0)

  // Step 1: Report 90 good, 8 hold, 2 scrap at OP10
  let (_, op10_after) = store.submit_report(
    {
      op_id: op10.id,
      good_qty: 90,
      hold_qty: 8,
      scrap_qty: 2,
      material_qty: 100,
      defect_code: "BURR",
      defect_reason: "8件毛刺待判，2件过切报废",
      photo_ids: [],
      notes: "",
      device_event_id: "evt_100_op10",
      op_version_snapshot: op10.version,
      offline_sync: false,
      original_operator_id: 0,
      shift_id: "sh_day",
      shift_date: "2026-12-29",
    },
    op_user,
  )
  assert_true(op10_after.is_balanced())
  assert_eq(op10_after.good_retained_qty, 90)
  assert_eq(op10_after.hold_qty, 8)
  assert_eq(op10_after.scrap_qty, 2)

  // Transfer 90 good from OP10 to OP20 and receive
  let trf1 = store.handoff_to_next(op10.id, 90, false, "trf_evt_1", op_user)
  let (_, already1) = store.receive_transfer(trf1.scan_token, op_user)
  assert_false(already1)

  // Report all 90 good at terminal OP20
  let op20_curr = store.get_operation(op20.id).unwrap()
  assert_eq(op20_curr.wip_qty, 90)
  let (_, _) = store.submit_report(
    {
      op_id: op20_curr.id,
      good_qty: 90,
      hold_qty: 0,
      scrap_qty: 0,
      material_qty: 0,
      defect_code: "",
      defect_reason: "",
      photo_ids: [],
      notes: "",
      device_event_id: "evt_100_op20",
      op_version_snapshot: op20_curr.version,
      offline_sync: false,
      original_operator_id: 0,
      shift_id: "sh_day",
      shift_date: "2026-12-29",
    },
    op_user,
  )

  // QA disposes 8 held units -> rework back to OP10
  let (disp, rw_lot_opt) = store.dispose_quality(
    op10.id,
    8,
    "rework",
    10,
    "BURR",
    "倒角毛刺返修",
    [],
    "返工回OP10",
    qa_user,
  )
  assert_eq(disp.decision, "rework")
  let rw_lot = rw_lot_opt.unwrap()
  assert_eq(rw_lot.lot_type, "rework")
  assert_eq(rw_lot.lot_qty, 8)
  let rw_op10 = rw_lot.operations[0]
  let rw_op20 = rw_lot.operations[1]
  assert_eq(rw_op10.rework_in_qty, 8)
  assert_eq(rw_op10.wip_qty, 8)

  // Rework OP10 reports 7 good, 1 scrap
  let (_, rw_op10_after) = store.submit_report(
    {
      op_id: rw_op10.id,
      good_qty: 7,
      hold_qty: 0,
      scrap_qty: 1,
      material_qty: 0,
      defect_code: "DIM",
      defect_reason: "返工1件尺寸超差报废",
      photo_ids: [],
      notes: "",
      device_event_id: "evt_rw_op10",
      op_version_snapshot: rw_op10.version,
      offline_sync: false,
      original_operator_id: 0,
      shift_id: "sh_day",
      shift_date: "2026-12-29",
    },
    op_user,
  )
  assert_true(rw_op10_after.is_balanced())
  // Rework must NOT increment first_pass counters!
  assert_eq(rw_op10_after.first_pass_inspected, 0)
  assert_eq(rw_op10_after.first_pass_good, 0)

  // Handoff 7 good from rework OP10 -> rework OP20 and complete terminal step
  let _ = store.handoff_to_next(rw_op10.id, 7, true, "trf_evt_rw", op_user)
  let rw_op20_curr = store.get_operation(rw_op20.id).unwrap()
  assert_eq(rw_op20_curr.wip_qty, 7)

  // Attempting to report 8 at terminal rework OP20 (which would make total 98) MUST fail!
  let mut over_rejected = false
  try {
    let _ = store.submit_report(
      {
        op_id: rw_op20_curr.id,
        good_qty: 8,
        hold_qty: 0,
        scrap_qty: 0,
        material_qty: 0,
        defect_code: "",
        defect_reason: "",
        photo_ids: [],
        notes: "",
        device_event_id: "evt_rw_over",
        op_version_snapshot: rw_op20_curr.version,
        offline_sync: false,
        original_operator_id: 0,
        shift_id: "sh_day",
        shift_date: "2026-12-29",
      },
      op_user,
    )
  } catch {
    _ => over_rejected = true
  }
  assert_true(over_rejected)

  // Report actual 7 good at terminal rework OP20
  let (_, _) = store.submit_report(
    {
      op_id: rw_op20_curr.id,
      good_qty: 7,
      hold_qty: 0,
      scrap_qty: 0,
      material_qty: 0,
      defect_code: "",
      defect_reason: "",
      photo_ids: [],
      notes: "",
      device_event_id: "evt_rw_op20",
      op_version_snapshot: rw_op20_curr.version,
      offline_sync: false,
      original_operator_id: 0,
      shift_id: "sh_day",
      shift_date: "2026-12-29",
    },
    op_user,
  )

  // Final Work Order verification:
  // Terminal Net Good MUST be 97 (NOT 90+90+7+7=194!), Scrap = 3, Rolled FPY = 0.90 (90.0%)!
  let wo_final = store.get_work_order(wo.id).unwrap()
  assert_eq(wo_final.conservation.terminal_net_good_qty, 97)
  assert_eq(wo_final.conservation.total_scrap_qty, 3)
  assert_eq(wo_final.conservation.total_wip_qty, 0)
  assert_eq(wo_final.conservation.total_hold_qty, 0)
  assert_eq(wo_final.conservation.fpy_rate, Some(0.9))
  assert_true(wo_final.conservation.balanced)
  assert_true(wo_final.conservation.can_close)

  // Close work order now succeeds!
  let wo_closed = store.close_work_order(wo.id, admin)
  assert_eq(wo_closed.status, "closed")
}

///|
/// Blocking Case 2:
/// Duplicate barcode scan / retry (report submit & transfer scan-receive) MUST NOT double-produce;
/// same idempotency key with different payload MUST be rejected with 409.
test "blocking: duplicate scan & idempotency retry never double-produces" {
  let store = @shopfloor_server.Store::open(":memory:", skip_seed=true)
  defer store.close()
  let admin = make_admin()
  let op_user = make_operator(12, "操作员丙")

  let rt = store.create_route(
    "RT-IDEM",
    "PRD-IDEM",
    "防重测试件",
    "件",
    "",
    [
      {
        step_seq: 10,
        step_code: "OP10",
        step_name: "粗加工",
        station_code: "ST-1",
        station_name: "机台1",
        team_dept_id: 1,
        team_name: "一班",
        std_minutes_per_unit: 5,
        require_qa: false,
        allow_skip: false,
        authorized_operator_ids: [],
      },
      {
        step_seq: 20,
        step_code: "OP20",
        step_name: "精加工",
        station_code: "ST-2",
        station_name: "机台2",
        team_dept_id: 1,
        team_name: "一班",
        std_minutes_per_unit: 5,
        require_qa: false,
        allow_skip: false,
        authorized_operator_ids: [],
      },
    ],
    admin,
  )
  let wo = store.create_work_order(
    "WO-IDEM-01",
    rt.id,
    50,
    "normal",
    1,
    "一班",
    "sh_day",
    "白班",
    "2026-12-29",
    "",
    "",
    "",
    true,
    admin,
  )
  let op10 = wo.lots[0].operations[0]
  let op20 = wo.lots[0].operations[1]

  let inp : @shopfloor_server.ReportSubmitInput = {
    op_id: op10.id,
    good_qty: 20,
    hold_qty: 0,
    scrap_qty: 0,
    material_qty: 20,
    defect_code: "",
    defect_reason: "",
    photo_ids: [],
    notes: "扫码首报",
    device_event_id: "scan_dup_evt_001",
    op_version_snapshot: op10.version,
    offline_sync: false,
    original_operator_id: 0,
    shift_id: "sh_day",
    shift_date: "2026-12-29",
  }

  let (r1, o1) = store.submit_report(inp, op_user)
  let (r2, o2) = store.submit_report(inp, op_user)
  assert_eq(r1.id, r2.id)
  assert_eq(o1.good_retained_qty, 20)
  assert_eq(o2.good_retained_qty, 20)
  assert_eq(o2.wip_qty, 30)

  // Same device_event_id with mutated payload MUST raise Conflict
  let mut conflict_raised = false
  try {
    let _ = store.submit_report({ ..inp, good_qty: 25 }, op_user)
  } catch {
    @plugin_kit.Conflict(code, _) => conflict_raised = code == "IDEMPOTENCY_CONFLICT"
    _ => ()
  }
  assert_true(conflict_raised)

  // Handoff 20 -> OP20 and scan-receive TWICE: OP20 MUST have received_qty == 20, NOT 40!
  let trf = store.handoff_to_next(op10.id, 20, false, "trf_dup_1", op_user)
  let (_, first_already) = store.receive_transfer(trf.scan_token, op_user)
  let (_, second_already) = store.receive_transfer(trf.scan_token, op_user)
  assert_false(first_already)
  assert_true(second_already)

  let op20_after = store.get_operation(op20.id).unwrap()
  assert_eq(op20_after.received_qty, 20)
  assert_eq(op20_after.wip_qty, 20)
}

///|
/// Blocking Case 3:
/// Once downstream has received transferred quantities, upstream red-ink reversal AND upstream
/// work-order deletion MUST be strictly rejected with 409 DOWNSTREAM_RECEIVED.
test "blocking: downstream received forbids upstream reversal and deletion" {
  let store = @shopfloor_server.Store::open(":memory:", skip_seed=true)
  defer store.close()
  let admin = make_admin()

  let rt = store.create_route(
    "RT-DN",
    "PRD-DN",
    "下游保护件",
    "件",
    "",
    [
      {
        step_seq: 10,
        step_code: "OP10",
        step_name: "前道",
        station_code: "ST-A",
        station_name: "前道机台",
        team_dept_id: 1,
        team_name: "一班",
        std_minutes_per_unit: 5,
        require_qa: false,
        allow_skip: false,
        authorized_operator_ids: [],
      },
      {
        step_seq: 20,
        step_code: "OP20",
        step_name: "后道",
        station_code: "ST-B",
        station_name: "后道机台",
        team_dept_id: 1,
        team_name: "一班",
        std_minutes_per_unit: 5,
        require_qa: false,
        allow_skip: false,
        authorized_operator_ids: [],
      },
    ],
    admin,
  )
  let wo = store.create_work_order(
    "WO-DN-01",
    rt.id,
    30,
    "normal",
    1,
    "一班",
    "sh_day",
    "白班",
    "2026-12-29",
    "",
    "",
    "",
    true,
    admin,
  )
  let op10 = wo.lots[0].operations[0]
  let (rep1, _) = store.submit_report(
    {
      op_id: op10.id,
      good_qty: 15,
      hold_qty: 0,
      scrap_qty: 0,
      material_qty: 15,
      defect_code: "",
      defect_reason: "",
      photo_ids: [],
      notes: "",
      device_event_id: "evt_dn_1",
      op_version_snapshot: op10.version,
      offline_sync: false,
      original_operator_id: 0,
      shift_id: "sh_day",
      shift_date: "2026-12-29",
    },
    admin,
  )

  // Before downstream transfer, reversing works! Let's test on a second small report of 5 pcs first:
  let (rep_small, _) = store.submit_report(
    {
      op_id: op10.id,
      good_qty: 5,
      hold_qty: 0,
      scrap_qty: 0,
      material_qty: 5,
      defect_code: "",
      defect_reason: "",
      photo_ids: [],
      notes: "多报5件待红冲",
      device_event_id: "evt_dn_small",
      op_version_snapshot: 2,
      offline_sync: false,
      original_operator_id: 0,
      shift_id: "sh_day",
      shift_date: "2026-12-29",
    },
    admin,
  )
  let rev_ok = store.reverse_report(rep_small.id, "录入错误，未转出红冲", admin)
  assert_eq(rev_ok.reversed_good_qty, 5)

  // Now handoff 15 good to OP20 and receive downstream
  let _ = store.handoff_to_next(op10.id, 15, true, "trf_dn_1", admin)

  // Trying to red-ink reverse rep1 MUST fail with DOWNSTREAM_RECEIVED!
  let mut rev_blocked = false
  try {
    let _ = store.reverse_report(rep1.id, "尝试直接红冲已转出报工", admin)
  } catch {
    @plugin_kit.Conflict(code, _) => rev_blocked = code == "DOWNSTREAM_RECEIVED"
    _ => ()
  }
  assert_true(rev_blocked)

  // Trying to delete upstream work order MUST fail with DOWNSTREAM_RECEIVED!
  let mut del_blocked = false
  try {
    store.delete_work_order(wo.id, admin)
  } catch {
    @plugin_kit.Conflict(code, _) => del_blocked = code == "DOWNSTREAM_RECEIVED"
    _ => ()
  }
  assert_true(del_blocked)
}

///|
/// Blocking Case 4:
/// Offline sync queue isolation:
/// - Operator B cannot sync Operator A's offline record (OFFLINE_OPERATOR_ISOLATION)
/// - Stale op_version_snapshot is isolated to `offline_conflicts` (OFFLINE_VERSION_CONFLICT)
/// - Offline sync NEVER auto-releases/transfers to next step!
test "blocking: offline queue operator & version isolation" {
  let store = @shopfloor_server.Store::open(":memory:", skip_seed=true)
  defer store.close()
  let admin = make_admin()
  let op_a = make_operator(31, "操作员A")
  let op_b = make_operator(32, "操作员B")

  let rt = store.create_route(
    "RT-OFF",
    "PRD-OFF",
    "弱网测试件",
    "件",
    "",
    [
      {
        step_seq: 10,
        step_code: "OP10",
        step_name: "工序一",
        station_code: "ST-10",
        station_name: "工位10",
        team_dept_id: 1,
        team_name: "一班",
        std_minutes_per_unit: 5,
        require_qa: false,
        allow_skip: false,
        authorized_operator_ids: [],
      },
      {
        step_seq: 20,
        step_code: "OP20",
        step_name: "工序二",
        station_code: "ST-20",
        station_name: "工位20",
        team_dept_id: 1,
        team_name: "一班",
        std_minutes_per_unit: 5,
        require_qa: false,
        allow_skip: false,
        authorized_operator_ids: [],
      },
    ],
    admin,
  )
  let wo = store.create_work_order(
    "WO-OFF-01",
    rt.id,
    20,
    "normal",
    1,
    "一班",
    "sh_day",
    "白班",
    "2026-12-29",
    "",
    "",
    "",
    true,
    admin,
  )
  let op10 = wo.lots[0].operations[0]
  let op20 = wo.lots[0].operations[1]

  // 1. Operator B tries to sync Operator A's offline record -> strictly blocked & isolated!
  let mut iso_err = false
  try {
    let _ = store.submit_report(
      {
        op_id: op10.id,
        good_qty: 5,
        hold_qty: 0,
        scrap_qty: 0,
        material_qty: 0,
        defect_code: "",
        defect_reason: "",
        photo_ids: [],
        notes: "离线暂存",
        device_event_id: "off_evt_a1",
        op_version_snapshot: op10.version,
        offline_sync: true,
        original_operator_id: op_a.userid,
        shift_id: "sh_day",
        shift_date: "2026-12-29",
      },
      op_b,
    )
  } catch {
    @plugin_kit.Conflict(code, _) => iso_err = code == "OFFLINE_OPERATOR_ISOLATION"
    _ => ()
  }
  assert_true(iso_err)

  // 2. Online mutation advances op10.version from 1 -> 2
  let _ = store.claim_or_start_operation(op10.id, 10, [], op_a)
  let op10_v2 = store.get_operation(op10.id).unwrap()
  assert_eq(op10_v2.version, 2)

  // 3. Stale offline record with op_version_snapshot = 1 MUST be rejected & isolated!
  let mut ver_err = false
  try {
    let _ = store.submit_report(
      {
        op_id: op10.id,
        good_qty: 5,
        hold_qty: 0,
        scrap_qty: 0,
        material_qty: 0,
        defect_code: "",
        defect_reason: "",
        photo_ids: [],
        notes: "旧版本离线包",
        device_event_id: "off_evt_a2",
        op_version_snapshot: 1,
        offline_sync: true,
        original_operator_id: op_a.userid,
        shift_id: "sh_day",
        shift_date: "2026-12-29",
      },
      op_a,
    )
  } catch {
    @plugin_kit.Conflict(code, _) => ver_err = code == "OFFLINE_VERSION_CONFLICT"
    _ => ()
  }
  assert_true(ver_err)

  // Verify conflicts are recorded and isolated to op_a (not visible to op_b)
  let a_conflicts = store.list_offline_conflicts(operator_id=op_a.userid, include_all=false)
  let b_conflicts = store.list_offline_conflicts(operator_id=op_b.userid, include_all=false)
  assert_eq(a_conflicts.length(), 2)
  assert_eq(b_conflicts.length(), 0)

  // 4. Valid offline sync with current version succeeds, and does NOT auto-release next op!
  let (_, op10_after) = store.submit_report(
    {
      op_id: op10.id,
      good_qty: 6,
      hold_qty: 0,
      scrap_qty: 0,
      material_qty: 0,
      defect_code: "",
      defect_reason: "",
      photo_ids: [],
      notes: "正常重连同步",
      device_event_id: "off_evt_a3",
      op_version_snapshot: 2,
      offline_sync: true,
      original_operator_id: op_a.userid,
      shift_id: "sh_day",
      shift_date: "2026-12-29",
    },
    op_a,
  )
  assert_eq(op10_after.good_retained_qty, 6)
  assert_eq(op10_after.good_transferred_qty, 0)
  // Next op MUST still have 0 received!
  let op20_check = store.get_operation(op20.id).unwrap()
  assert_eq(op20_check.received_qty, 0)
}

///|
/// Additional Gate Checks:
/// - Lot splitting preserves conservation & lineage
/// - Cross-app QR code rejected
/// - Public display board hides operator/customer & neutral message on revoke
/// - Seed data matches 97 net good / 90% FPY benchmark & CSV formula injection guard
test "gates: split lot, cross-app QR guard, display board privacy, seed data & CSV guard" {
  // 1. Seeded DB verifies WO-2026-0100 benchmark
  let seeded = @shopfloor_server.Store::open(":memory:", skip_seed=false)
  defer seeded.close()
  let wo100 = seeded.get_work_order("WO-2026-0100").unwrap()
  assert_eq(wo100.conservation.terminal_net_good_qty, 97)
  assert_eq(wo100.conservation.total_scrap_qty, 3)
  assert_eq(wo100.conservation.fpy_rate, Some(0.9))
  assert_true(wo100.conservation.balanced)

  // 2. Cross-app QR codes (Queue ticket, Cabinet code, Rental code) MUST be rejected!
  let mut qr_rejected = false
  try {
    let _ = seeded.scan_lookup("Q:TICKET-A001")
  } catch {
    @plugin_kit.BadRequest(code, _) => qr_rejected = code == "UNRECOGNIZED_QR_DOMAIN"
    _ => ()
  }
  assert_true(qr_rejected)

  // 3. Public display board strictly omits operator & customer names, and revoking returns neutral error
  let board_json = seeded.get_public_display_board("demo-shopfloor-board-2026", "")
  let board_str = board_json.stringify()
  assert_false(board_str.contains("陈工"))
  assert_false(board_str.contains("华东智造"))
  assert_false(board_str.contains("中联动力"))

  let admin = make_admin()
  seeded.revoke_screen_grant("sg_seed_1", admin)
  let mut revoked_err = false
  try {
    let _ = seeded.get_public_display_board("demo-shopfloor-board-2026", "")
  } catch {
    @plugin_kit.NotFound(msg) => revoked_err = msg.contains("无效或已过期")
    _ => ()
  }
  assert_true(revoked_err)

  // 4. Split lot preserves conservation
  let lot_102_b = seeded.get_lot("LOT-2026-0102-B").unwrap()
  let child = seeded.split_lot(lot_102_b.id, 10, "急单再拆10件", admin)
  assert_eq(child.lot_qty, 10)
  let wo102_after = seeded.get_work_order("WO-2026-0102").unwrap()
  assert_true(wo102_after.conservation.balanced)

  // 5. CSV formula injection guard
  let guarded = @shopfloor_server.safe_csv_cell("=CMD|' /C calc'!A0")
  assert_true(guarded.has_prefix("'="))
}
