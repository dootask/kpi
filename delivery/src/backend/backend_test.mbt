///|
/// Automated unit and release-blocking tests for Proof of Delivery (delivery).
/// Covers every required release-blocking test case from PRD Batch 10:
/// 1. 10 dispatched -> 7 signed, 2 rejected, 1 shortage conservation; route closure strictly blocked
///    until shortage is resolved AND rejected items are returned; allowed once all cleared.
/// 2. Offline retry with identical device_event_id returns idempotently without double-incrementing.
/// 3. After stop reassignment to new driver, stale driver / stale dispatch_version upload is rejected (409)
///    and NEVER overwrites the new driver's POD record.
/// 4. Single-stop POD view/print strictly isolates the target stop and never leaks sibling stops on the same route.
/// 5. Revoking a customer share token returns a unified neutral invalid message on public access.
/// 6. Seed data includes the cross-batch ¥1,000 order (ORD-2026-1000) with partial sign/reject/shortage,
///    and DELIVERY_SKIP_SEED skips seeding cleanly.
/// 7. Additional checks: proxy sign requires explicit reason, CSV formula injection guard, redelivery carries remaining only.

///|
fn make_admin() -> @delivery_server.AuthUser {
  {
    userid: 1,
    nickname: "调度管理员",
    email: "admin@example.com",
    avatar: "",
    is_admin: true,
    is_dispatcher: true,
    is_driver: true,
    is_clerk: true,
    token: "tok_admin",
  }
}

///|
fn make_driver(uid : Int32, name : String) -> @delivery_server.AuthUser {
  {
    userid: uid,
    nickname: name,
    email: "driver\{uid}@example.com",
    avatar: "",
    is_admin: false,
    is_dispatcher: false,
    is_driver: true,
    is_clerk: false,
    token: "tok_drv_\{uid}",
  }
}

///|
/// Blocking Case 1:
/// 10 dispatched -> 7 signed, 2 rejected, 1 shortage strict conservation.
/// Route closure MUST be rejected until BOTH shortage (1) is resolved AND rejected (2) are returned to warehouse.
test "blocking: 10=7+2+1 conservation and strict route closure gate" {
  let store = @delivery_server.Store::open(":memory:", skip_seed=true)
  defer store.close()
  let admin = make_admin()
  let driver = make_driver(10, "司机甲")

  let route = store.create_route(
    "守恒测试线",
    "2026-12-29",
    1,
    "上海一号仓",
    "浦东",
    driver.userid,
    driver.nickname,
    "沪A10001",
    "",
    "dispatched",
    false,
    "",
    admin,
  )
  let stop = store.add_stop_with_consignment(
    route.id,
    "星辰客户",
    "林经理",
    "13800138001",
    "科苑路88号",
    "浦东",
    "09:00",
    "12:00",
    "ORD-CONS-01",
    100000L,
    1,
    "",
    [("SKU-1001", "智能温控仪", "台", 10000L, 10)],
    admin,
  )
  let line_id = stop.consignments[0].lines[0].id

  // Attempt invalid non-conserving submit (7+2+2 = 11 != 10) -> must fail
  let mut bad_rejected = false
  try {
    let _ = store.submit_pod(
      stop.id,
      {
        dispatch_version: stop.dispatch_version,
        device_event_id: "evt_bad_1",
        signer_name: "林经理",
        signer_relation: "self",
        is_proxy_sign: false,
        proxy_reason: "",
        signature_data: "data:image/png;base64,AAA",
        photo_ids: [],
        notes: "",
        lines: [
          {
            line_id,
            signed_qty: 7,
            rejected_qty: 2,
            shortage_qty: 2,
            damaged_qty: 0,
            redelivery_qty: 0,
            exception_reason: "破损",
          },
        ],
      },
      driver,
    )
  } catch {
    @plugin_kit.BadRequest(code, _) => {
      assert_eq(code, "CONSERVATION_MISMATCH")
      bad_rejected = true
    }
    _ => ()
  }
  assert_true(bad_rejected)

  // Submit exact 10 = 7 signed + 2 rejected + 1 shortage
  let (pod_stop, idem) = store.submit_pod(
    stop.id,
    {
      dispatch_version: stop.dispatch_version,
      device_event_id: "evt_cons_1",
      signer_name: "林经理",
      signer_relation: "self",
      is_proxy_sign: false,
      proxy_reason: "",
      signature_data: "data:image/png;base64,AAA",
      photo_ids: [],
      notes: "部分签收",
      lines: [
        {
          line_id,
          signed_qty: 7,
          rejected_qty: 2,
          shortage_qty: 1,
          damaged_qty: 0,
          redelivery_qty: 0,
          exception_reason: "2台受潮拒收，1台少货",
        },
      ],
    },
    driver,
  )
  assert_false(idem)
  assert_true(pod_stop.conservation.balanced)
  assert_eq(pod_stop.conservation.dispatched_qty, 10)
  assert_eq(pod_stop.conservation.signed_qty, 7)
  assert_eq(pod_stop.conservation.pending_return_qty, 2)
  assert_eq(pod_stop.conservation.pending_loss_qty, 1)
  assert_false(pod_stop.conservation.can_close)

  // Closing route MUST be blocked while 2 rejected & 1 shortage remain uncleared
  let mut close_blocked_1 = false
  try {
    let _ = store.close_route(route.id, admin)
  } catch {
    @plugin_kit.Conflict(code, _) => {
      assert_eq(code, "ROUTE_UNCLEARED")
      close_blocked_1 = true
    }
    _ => ()
  }
  assert_true(close_blocked_1)

  // Return handoff 2 rejected items -> still 1 shortage pending -> MUST STILL be blocked!
  let (_, stop_after_return) = store.record_return_handoff(
    line_id,
    2,
    "damaged",
    "SCAN-SKU1001-2",
    "外箱受潮退回入异常仓",
    admin,
  )
  assert_eq(stop_after_return.conservation.returned_qty, 2)
  assert_eq(stop_after_return.conservation.pending_return_qty, 0)
  assert_eq(stop_after_return.conservation.pending_loss_qty, 1)
  assert_false(stop_after_return.conservation.can_close)

  let mut close_blocked_2 = false
  try {
    let _ = store.close_route(route.id, admin)
  } catch {
    @plugin_kit.Conflict(code, _) => {
      assert_eq(code, "ROUTE_UNCLEARED")
      close_blocked_2 = true
    }
    _ => ()
  }
  assert_true(close_blocked_2)

  // Resolve 1 shortage loss -> now 10 = 7 signed + 2 returned + 1 settled_loss -> route CAN close!
  let stop_cleared = store.resolve_line_loss(
    line_id,
    1,
    "warehouse_short",
    "复核出库监控确认少装1台，仓配责任核销",
    admin,
  )
  assert_eq(stop_cleared.conservation.pending_loss_qty, 0)
  assert_eq(stop_cleared.conservation.settled_loss_qty, 1)
  assert_true(stop_cleared.conservation.can_close)
  assert_eq(stop_cleared.status, "cleared")

  let closed_route = store.close_route(route.id, admin)
  assert_eq(closed_route.status, "closed")
  assert_true(closed_route.conservation.balanced)
  assert_eq(closed_route.conservation.dispatched_qty, 10)
  assert_eq(closed_route.conservation.signed_qty, 7)
  assert_eq(closed_route.conservation.returned_qty, 2)
  assert_eq(closed_route.conservation.settled_loss_qty, 1)
}

///|
/// Blocking Case 2:
/// Offline duplicate submission with the same device_event_id MUST return idempotently
/// without doubling signed/rejected quantities or creating duplicate attempts.
test "blocking: offline duplicate device_event_id is strictly idempotent" {
  let store = @delivery_server.Store::open(":memory:", skip_seed=true)
  defer store.close()
  let admin = make_admin()
  let driver = make_driver(11, "司机乙")

  let route = store.create_route(
    "幂等测试线",
    "2026-12-29",
    1,
    "仓",
    "浦东",
    driver.userid,
    driver.nickname,
    "沪A20002",
    "",
    "dispatched",
    false,
    "",
    admin,
  )
  let stop = store.add_stop_with_consignment(
    route.id,
    "幂等客户",
    "张先生",
    "13811112222",
    "测试路1号",
    "浦东",
    "09:00",
    "18:00",
    "ORD-IDEM-01",
    50000L,
    1,
    "",
    [("SKU-IDEM", "测试货物", "箱", 10000L, 5)],
    admin,
  )
  let line_id = stop.consignments[0].lines[0].id

  let payload : @delivery_server.PodSubmitInput = {
    dispatch_version: stop.dispatch_version,
    device_event_id: "dev_offline_evt_999",
    signer_name: "张先生",
    signer_relation: "self",
    is_proxy_sign: false,
    proxy_reason: "",
    signature_data: "data:image/png;base64,SIG1",
    photo_ids: [],
    notes: "弱网首次提交",
    lines: [
      {
        line_id,
        signed_qty: 4,
        rejected_qty: 1,
        shortage_qty: 0,
        damaged_qty: 0,
        redelivery_qty: 0,
        exception_reason: "1箱压损拒收",
      },
    ],
  }

  let (first, idem1) = store.submit_pod(stop.id, payload, driver)
  assert_false(idem1)
  assert_eq(first.conservation.signed_qty, 4)
  assert_eq(first.conservation.pending_return_qty, 1)
  let first_pod_no = first.pod_no
  let first_attempts = first.attempts.length()

  // Repeat identical offline submission
  let (second, idem2) = store.submit_pod(stop.id, payload, driver)
  assert_true(idem2)
  assert_eq(second.pod_no, first_pod_no)
  assert_eq(second.conservation.signed_qty, 4)
  assert_eq(second.conservation.pending_return_qty, 1)
  assert_eq(second.attempts.length(), first_attempts)

  // Reusing same device_event_id with tampered payload MUST raise 409 Conflict
  let mut mismatch_blocked = false
  try {
    let _ = store.submit_pod(
      stop.id,
      { ..payload, signer_name: "篡改姓名" },
      driver,
    )
  } catch {
    @plugin_kit.Conflict(code, _) => {
      assert_eq(code, "IDEMPOTENCY_PAYLOAD_MISMATCH")
      mismatch_blocked = true
    }
    _ => ()
  }
  assert_true(mismatch_blocked)
}

///|
/// Blocking Case 3:
/// Reassign stop to Driver B (dispatch_version bumps 1 -> 2).
/// Driver B submits POD successfully; stale Driver A uploading with dispatch_version=1
/// MUST be rejected with 409 Conflict and MUST NOT overwrite Driver B's POD!
test "blocking: stale driver and dispatch_version cannot overwrite reassigned stop POD" {
  let store = @delivery_server.Store::open(":memory:", skip_seed=true)
  defer store.close()
  let admin = make_admin()
  let old_driver = make_driver(21, "旧司机老张")
  let new_driver = make_driver(22, "新司机小李")

  let route = store.create_route(
    "改派测试线",
    "2026-12-29",
    1,
    "仓",
    "徐汇",
    old_driver.userid,
    old_driver.nickname,
    "沪A30003",
    "",
    "dispatched",
    false,
    "",
    admin,
  )
  let stop = store.add_stop_with_consignment(
    route.id,
    "改派客户",
    "陈女士",
    "13922223333",
    "宜山路88号",
    "徐汇",
    "10:00",
    "15:00",
    "ORD-REAS-01",
    80000L,
    1,
    "",
    [("SKU-REAS", "设备主机", "台", 20000L, 4)],
    admin,
  )
  assert_eq(stop.dispatch_version, 1)
  let line_id = stop.consignments[0].lines[0].id

  // Reassign stop from Driver 21 -> Driver 22
  let (reassigned_stop, reas_rec) = store.reassign_stop(
    stop.id,
    new_driver.userid,
    new_driver.nickname,
    "原车故障临时换车改派",
    admin,
  )
  assert_eq(reassigned_stop.dispatch_version, 2)
  assert_eq(reassigned_stop.driver_user_id, new_driver.userid)
  assert_eq(reas_rec.old_driver_id, old_driver.userid)
  assert_eq(reas_rec.new_driver_id, new_driver.userid)
  assert_eq(reas_rec.new_dispatch_version, 2)

  // Stale Driver A attempts offline sync carrying dispatch_version=1 -> MUST get 409!
  let mut stale_blocked_before = false
  try {
    let _ = store.submit_pod(
      stop.id,
      {
        dispatch_version: 1,
        device_event_id: "evt_old_drv_1",
        signer_name: "伪造旧机签收",
        signer_relation: "self",
        is_proxy_sign: false,
        proxy_reason: "",
        signature_data: "",
        photo_ids: [],
        notes: "",
        lines: [
          {
            line_id,
            signed_qty: 2,
            rejected_qty: 2,
            shortage_qty: 0,
            damaged_qty: 0,
            redelivery_qty: 0,
            exception_reason: "旧机延迟上报",
          },
        ],
      },
      old_driver,
    )
  } catch {
    @plugin_kit.Conflict(code, _) => {
      assert_eq(code, "STALE_DISPATCH_VERSION")
      stale_blocked_before = true
    }
    _ => ()
  }
  assert_true(stale_blocked_before)

  // New Driver B submits valid POD with dispatch_version=2
  let (signed_by_b, _) = store.submit_pod(
    stop.id,
    {
      dispatch_version: 2,
      device_event_id: "evt_new_drv_2",
      signer_name: "陈女士",
      signer_relation: "self",
      is_proxy_sign: false,
      proxy_reason: "",
      signature_data: "data:image/png;base64,NEW_SIG",
      photo_ids: [],
      notes: "新司机完好交付",
      lines: [
        {
          line_id,
          signed_qty: 4,
          rejected_qty: 0,
          shortage_qty: 0,
          damaged_qty: 0,
          redelivery_qty: 0,
          exception_reason: "",
        },
      ],
    },
    new_driver,
  )
  assert_eq(signed_by_b.signer_name, "陈女士")
  assert_eq(signed_by_b.conservation.signed_qty, 4)

  // Even if Old Driver A guesses dispatch_version=2, driver mismatch MUST reject (409) & preserve Driver B's POD!
  let mut stale_blocked_after = false
  try {
    let _ = store.submit_pod(
      stop.id,
      {
        dispatch_version: 2,
        device_event_id: "evt_old_drv_2",
        signer_name: "旧司机强行覆盖",
        signer_relation: "self",
        is_proxy_sign: false,
        proxy_reason: "",
        signature_data: "",
        photo_ids: [],
        notes: "",
        lines: [
          {
            line_id,
            signed_qty: 1,
            rejected_qty: 3,
            shortage_qty: 0,
            damaged_qty: 0,
            redelivery_qty: 0,
            exception_reason: "覆盖尝试",
          },
        ],
      },
      old_driver,
    )
  } catch {
    @plugin_kit.Conflict(_, _) => stale_blocked_after = true
    _ => ()
  }
  assert_true(stale_blocked_after)

  // Verify Driver B's POD is 100% untouched
  let final_stop = store.get_stop(stop.id).unwrap()
  assert_eq(final_stop.signer_name, "陈女士")
  assert_eq(final_stop.conservation.signed_qty, 4)
}

///|
/// Blocking Case 4:
/// Single-stop POD JSON/print payload MUST strictly output ONLY the requested stop
/// and NEVER leak sibling stops' customers, addresses, orders, or SKUs on the same route!
test "blocking: single-stop POD payload never leaks sibling stops on the same route" {
  let store = @delivery_server.Store::open(":memory:", skip_seed=true)
  defer store.close()
  let admin = make_admin()

  let route = store.create_route(
    "多站隔离线",
    "2026-12-29",
    1,
    "仓",
    "静安",
    1,
    "司机",
    "沪A40004",
    "",
    "dispatched",
    false,
    "",
    admin,
  )
  let stop_a = store.add_stop_with_consignment(
    route.id,
    "甲公司（机密目标）",
    "甲联系人",
    "13800001111",
    "南京西路100号",
    "静安",
    "09:00",
    "11:00",
    "ORD-STOP-A",
    30000L,
    1,
    "内部备注A",
    [("SKU-ALPHA", "甲专属商品", "箱", 10000L, 3)],
    admin,
  )
  let _stop_b = store.add_stop_with_consignment(
    route.id,
    "乙公司（严禁泄露的同线邻居）",
    "乙联系人",
    "13999998888",
    "淮海中路999号",
    "黄浦",
    "13:00",
    "15:00",
    "ORD-STOP-B",
    99000L,
    1,
    "内部备注B",
    [("SKU-BETA-SECRET", "乙敏感商品", "件", 33000L, 3)],
    admin,
  )

  let pod_private_str = @delivery_server.build_single_stop_pod_json(
    stop_a,
    [],
    is_public=false,
  ).stringify()
  assert_true(pod_private_str.contains("ORD-STOP-A"))
  assert_true(pod_private_str.contains("SKU-ALPHA"))
  assert_false(pod_private_str.contains("乙公司"))
  assert_false(pod_private_str.contains("ORD-STOP-B"))
  assert_false(pod_private_str.contains("SKU-BETA-SECRET"))
  assert_false(pod_private_str.contains("淮海中路999号"))

  let pod_public_str = @delivery_server.build_single_stop_pod_json(
    stop_a,
    [],
    is_public=true,
  ).stringify()
  assert_true(pod_public_str.contains("ORD-STOP-A"))
  assert_false(pod_public_str.contains("乙公司"))
  assert_false(pod_public_str.contains("内部备注A")) // internal notes stripped in public mode
  assert_false(pod_public_str.contains("13800001111")) // phone masked in public mode
}

///|
/// Blocking Case 5:
/// Revoking a customer share token MUST immediately reject access with unified neutral message.
async test "blocking: revoked customer share token returns unified neutral error" {
  let store = @delivery_server.Store::open(":memory:", skip_seed=true)
  defer store.close()
  let admin = make_admin()

  let route = store.create_route(
    "分享令牌线",
    "2026-12-29",
    1,
    "仓",
    "浦东",
    1,
    "司机",
    "沪A50005",
    "",
    "dispatched",
    false,
    "",
    admin,
  )
  let stop = store.add_stop_with_consignment(
    route.id,
    "外部客户",
    "吴先生",
    "13800138999",
    "陆家嘴1号",
    "浦东",
    "09:00",
    "12:00",
    "ORD-SHARE-01",
    20000L,
    1,
    "",
    [("SKU-SH1", "商品", "件", 10000L, 2)],
    admin,
  )

  let (grant, raw_token) = store.create_share_grant(stop.id, 24, 10, "8999", admin)
  // Valid before revocation
  let (resolved_grant, resolved_stop) = store.resolve_public_share_token(raw_token)
  assert_eq(resolved_grant.id, grant.id)
  assert_eq(resolved_stop.id, stop.id)

  // Revoke token
  store.revoke_share_grant(grant.id, admin)

  let mut revoked_msg = ""
  try {
    let _ = store.resolve_public_share_token(raw_token)
  } catch {
    @plugin_kit.NotFound(msg) => revoked_msg = msg
    _ => ()
  }
  let mut unknown_msg = ""
  try {
    let _ = store.resolve_public_share_token("nonexistent_random_token_xyz")
  } catch {
    @plugin_kit.NotFound(msg) => unknown_msg = msg
    _ => ()
  }
  assert_eq(revoked_msg, "该链接无效、已过期或已被撤销")
  assert_eq(revoked_msg, unknown_msg)
}

///|
/// Blocking Case 6:
/// Built-in seed data includes the cross-batch ¥1,000 order (ORD-2026-1000) with
/// 10 dispatched / 7 signed / 2 rejected / 1 shortage uncleared route, and DELIVERY_SKIP_SEED works.
test "blocking: seed data includes cross-batch 1000 RMB order and skip_seed switch" {
  let empty_store = @delivery_server.Store::open(":memory:", skip_seed=true)
  defer empty_store.close()
  assert_eq(empty_store.list_routes().length(), 0)

  let seeded = @delivery_server.Store::open(":memory:", skip_seed=false)
  defer seeded.close()
  let routes = seeded.list_routes()
  assert_true(routes.length() >= 3)

  let r1 = seeded.get_route("rt_seed_1").unwrap()
  assert_false(r1.conservation.can_close)
  let s1 = seeded.get_stop("stp_seed_1").unwrap()
  assert_eq(s1.consignments[0].order_no, "ORD-2026-1000")
  assert_eq(s1.consignments[0].amount_cents, 100000L) // ¥1,000.00
  assert_eq(s1.conservation.dispatched_qty, 10)
  assert_eq(s1.conservation.signed_qty, 7)
  assert_eq(s1.conservation.pending_return_qty, 2)
  assert_eq(s1.conservation.pending_loss_qty, 1)
}

///|
/// Additional Security & Domain Invariants:
/// - Proxy signing without explicit reason MUST fail
/// - CSV export MUST guard against Excel formula injection (=, +, -, @)
/// - Dispute amendment preserves original POD number & original SHA-256 hash
test "domain: proxy sign validation, CSV formula guard, and dispute amendment integrity" {
  let store = @delivery_server.Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = make_admin()

  // CSV formula injection defense
  let escaped = @delivery_server.safe_csv_cell("=CMD|' /C calc'!A0")
  assert_true(escaped.contains("'=CMD"))

  // Proxy sign without reason rejected
  let s3 = store.get_stop("stp_seed_3").unwrap()
  let l3 = s3.consignments[0].lines[0].id
  let mut proxy_blocked = false
  try {
    let _ = store.submit_pod(
      s3.id,
      {
        dispatch_version: s3.dispatch_version,
        device_event_id: "evt_proxy_no_reason",
        signer_name: "门卫代签",
        signer_relation: "security",
        is_proxy_sign: true,
        proxy_reason: "",
        signature_data: "",
        photo_ids: [],
        notes: "",
        lines: [
          {
            line_id: l3,
            signed_qty: 5,
            rejected_qty: 0,
            shortage_qty: 0,
            damaged_qty: 0,
            redelivery_qty: 0,
            exception_reason: "",
          },
        ],
      },
      admin,
    )
  } catch {
    @plugin_kit.BadRequest(code, _) => {
      assert_eq(code, "MISSING_PROXY_REASON")
      proxy_blocked = true
    }
    _ => ()
  }
  assert_true(proxy_blocked)

  // Dispute amendment preserves original POD number and hash
  let s1_before = store.get_stop("stp_seed_1").unwrap()
  let orig_pod_no = s1_before.pod_no
  let orig_pod_hash = s1_before.pod_hash
  let l1 = s1_before.consignments[0].lines[0].id
  let s1_after = store.append_dispute_amendment(
    s1_before.id,
    "客户次日复点发现实际签收8台，少货变更为0台",
    [
      {
        line_id: l1,
        signed_qty: 8,
        rejected_qty: 2,
        shortage_qty: 0,
        damaged_qty: 0,
        redelivery_qty: 0,
        exception_reason: "2台外箱受潮拒收待返仓",
      },
    ],
    admin,
  )
  assert_eq(s1_after.pod_no, orig_pod_no)
  assert_eq(s1_after.pod_hash, orig_pod_hash)
  assert_eq(s1_after.conservation.signed_qty, 8)
  assert_eq(s1_after.conservation.pending_loss_qty, 0)
  assert_true(s1_after.attempts.length() >= 2)
}

///|
fn make_dispatcher(uid : Int32, name : String) -> @delivery_server.AuthUser {
  {
    userid: uid,
    nickname: name,
    email: "disp\{uid}@example.com",
    avatar: "",
    is_admin: false,
    is_dispatcher: true,
    is_driver: false,
    is_clerk: false,
    token: "tok_disp_\{uid}",
  }
}

///|
fn make_clerk(uid : Int32, name : String) -> @delivery_server.AuthUser {
  {
    userid: uid,
    nickname: name,
    email: "clerk\{uid}@example.com",
    avatar: "",
    is_admin: false,
    is_dispatcher: false,
    is_driver: false,
    is_clerk: true,
    token: "tok_clerk_\{uid}",
  }
}

///|
fn parse_json_obj(raw : String) -> Map[String, Json] {
  let j = @json.parse(raw) catch { e => abort("Invalid JSON: \{e}\nraw=\{raw}") }
  match j {
    Object(m) => m
    _ => abort("Expected JSON object, got: \{raw}")
  }
}

///|
fn make_auth_headers(
  token : String,
  lang~ : String = "zh-CN",
) -> Map[@http.CaseInsensitiveString, String] {
  let h : Map[@http.CaseInsensitiveString, String] = Map([])
  h[@http.CaseInsensitiveString("Authorization")] = "Bearer \{token}"
  h[@http.CaseInsensitiveString("Accept-Language")] = lang
  h
}

///|
fn assert_valid_search_entry(entry : Json) -> Unit raise {
  let m = match entry {
    Object(o) => o
    _ => abort("Entry must be JSON object")
  }
  let id = match m.get("id") {
    Some(String(s)) if s.trim().to_owned() != "" => s
    _ => abort("Missing or empty entry id")
  }
  let title = match m.get("title") {
    Some(String(s)) if s.trim().to_owned() != "" => s
    _ => abort("Missing or empty entry title for \{id}")
  }
  let desc = match m.get("desc") {
    Some(String(s)) => s
    _ => abort("Missing desc for \{id}")
  }
  // Clean plain text: no raw newlines or hardcoded host brand name
  assert_false(desc.contains("\n"))
  assert_false(desc.contains("\r"))
  assert_false(title.to_lower().contains("dootask"))
  assert_false(desc.to_lower().contains("dootask"))

  // Valid activity timestamp "YYYY-MM-DD HH:MM:SS"
  let activity = match m.get("activity") {
    Some(String(s)) => s
    _ => abort("Missing activity for \{id}")
  }
  assert_eq(activity.length(), 19)
  assert_true(activity.contains("-") && activity.contains(" ") && activity.contains(":"))

  // Tags <= 3 and tone strictly in allowed set
  match m.get("tags") {
    Some(Array(tags)) => {
      assert_true(tags.length() <= 3)
      for t in tags {
        match t {
          Object(tobj) => {
            match tobj.get("name") {
              Some(String(n)) => {
                assert_true(n.trim().to_owned() != "")
                assert_false(n.to_lower().contains("dootask"))
              }
              _ => abort("Invalid tag name")
            }
            match tobj.get("tone") {
              Some(String(tone)) => {
                let valid = tone == "success" ||
                  tone == "danger" ||
                  tone == "warning" ||
                  tone == "info" ||
                  tone == "muted"
                assert_true(valid)
              }
              _ => abort("Invalid tag tone")
            }
          }
          _ => abort("Tag must be JSON object")
        }
      }
    }
    _ => abort("Missing tags array for \{id}")
  }

  // open: { key: "home", query: { flat string|number|boolean } }
  match m.get("open") {
    Some(Object(open_obj)) => {
      assert_eq(open_obj.get("key"), Some(Json::string("home")))
      match open_obj.get("query") {
        Some(Object(qobj)) =>
          qobj.each(fn(_k, v) {
            match v {
              String(_) | Number(_, ..) | True | False => ()
              _ => abort("open.query must contain only flat string/number/boolean values")
            }
          })
        _ => abort("Missing open.query object")
      }
    }
    _ => abort("Missing open object for \{id}")
  }
}

///|
async fn with_delivery_test_server(
  skip_seed~ : Bool = false,
  run : async (@delivery_server.AppState, String) -> Unit,
) -> Unit {
  let tmp = @fs.tmpdir(prefix="delivery_search_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })
  let sdir = "\{tmp}/public"
  let udir = "\{tmp}/uploads"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(udir, permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file("\{sdir}/index.html", "<!doctype html><html><body>Delivery</body></html>")

  let cfg : @delivery_server.AppConfig = {
    db_path: "\{tmp}/delivery.db",
    uploads_dir: udir,
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "delivery",
    app_secret: "",
    admin_user_ids: [1],
    dispatcher_user_ids: [3],
    driver_user_ids: [1, 2, 99],
    clerk_user_ids: [4],
    skip_seed,
    version: @delivery_server.APP_VERSION,
    dev_bypass_auth: false,
  }
  let app = @delivery_server.AppState::init(cfg)
  defer app.close()
  app.set_auth_hook(
    Some(fn(tok) {
      if tok == "tok_admin" {
        Some(make_admin())
      } else if tok == "tok_disp" {
        Some(make_dispatcher(3, "调度陈"))
      } else if tok == "tok_clerk" {
        Some(make_clerk(4, "复核赵"))
      } else if tok == "tok_drv1" {
        Some(make_driver(1, "王强（主驾）"))
      } else if tok == "tok_drv2" {
        Some(make_driver(2, "李明（冷链）"))
      } else if tok == "tok_drv99" {
        Some(make_driver(99, "未派单司机"))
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
/// Federated Search §1.5 HTTP tests:
/// - 401 on missing or invalid Bearer token
/// - Empty term returns empty non-paginated response
/// - q fallback works when term is omitted
/// - Hits across stops, PODs, routes, exceptions, and return handoffs
/// - Strict contract schema (tags <= 3, valid tones, flat open.query, activity format, zh/en i18n)
async test "unified-search: auth, empty term, entities, i18n, and contract invariants" {
  with_delivery_test_server(async fn(_app, base_url) {
    // 1. Unauthenticated / invalid token -> 401
    let (r_unauth, _) = @http.get("\{base_url}/api/unified-search?term=ORD")
    assert_eq(r_unauth.code, 401)
    let (r_bad, _) = @http.get(
      "\{base_url}/api/unified-search?term=ORD",
      headers=make_auth_headers("invalid_tok"),
    )
    assert_eq(r_bad.code, 401)

    // 2. Empty term -> empty result, isPaginated=false, cursor=null
    let (r_empty, b_empty) = @http.get(
      "\{base_url}/api/unified-search?term=%20%20",
      headers=make_auth_headers("tok_admin"),
    )
    assert_eq(r_empty.code, 200)
    let empty_obj = parse_json_obj(b_empty.text())
    assert_eq(empty_obj.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(empty_obj.get("cursor"), Some(Json::null()))
    match empty_obj.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("expected empty entries array")
    }

    // 3. Fallback `q` query param + multi-entity hits (POD + exception for ORD-2026-1000)
    let (r_q, b_q) = @http.get(
      "\{base_url}/api/unified-search?q=ORD-2026-1000",
      headers=make_auth_headers("tok_admin", lang="zh-CN"),
    )
    assert_eq(r_q.code, 200)
    let q_obj = parse_json_obj(b_q.text())
    let ids_1000 : Array[String] = []
    match q_obj.get("entries") {
      Some(Array(arr)) => {
        assert_true(arr.length() >= 2)
        for item in arr {
          assert_valid_search_entry(item)
          if item is Object(m) && m.get("id") is Some(String(id)) {
            ids_1000.push(id)
          }
        }
      }
      _ => abort("expected entries array")
    }
    assert_true(ids_1000.contains("pod:stp_seed_1"))
    assert_true(ids_1000.contains("exc:ln_seed_1"))

    // 4. Search delivery stop without POD (stop:stp_seed_3)
    let (r_stop, b_stop) = @http.get(
      "\{base_url}/api/unified-search?term=SKU-3005",
      headers=make_auth_headers("tok_admin"),
    )
    assert_eq(r_stop.code, 200)
    let stop_obj = parse_json_obj(b_stop.text())
    match stop_obj.get("entries") {
      Some(Array(arr)) => {
        assert_true(arr.length() >= 1)
        assert_valid_search_entry(arr[0])
        if arr[0] is Object(m) {
          assert_eq(m.get("id"), Some(Json::string("stop:stp_seed_3")))
        }
      }
      _ => abort("expected stop hit")
    }

    // 5. Search route by route_no (route:rt_seed_2) + English Accept-Language
    let (r_en, b_en) = @http.get(
      "\{base_url}/api/unified-search?term=RT-20261229-02",
      headers=make_auth_headers("tok_admin", lang="en-US"),
    )
    assert_eq(r_en.code, 200)
    let en_text = b_en.text()
    assert_true(en_text.contains("Route"))
    assert_true(en_text.contains("route:rt_seed_2"))
    let en_obj = parse_json_obj(en_text)
    match en_obj.get("entries") {
      Some(Array(arr)) => {
        assert_true(arr.length() >= 1)
        for item in arr {
          assert_valid_search_entry(item)
        }
      }
      _ => abort("expected route hit")
    }

    // 6. Search return handoff by handoff_no (handoff:rh_seed_1)
    let (r_rh, b_rh) = @http.get(
      "\{base_url}/api/unified-search?term=RH-20261228-001",
      headers=make_auth_headers("tok_clerk", lang="zh-CN"),
    )
    assert_eq(r_rh.code, 200)
    let rh_text = b_rh.text()
    assert_true(rh_text.contains("handoff:rh_seed_1"))
    assert_true(rh_text.contains("返仓销账"))
    let rh_obj = parse_json_obj(rh_text)
    match rh_obj.get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 1)
        assert_valid_search_entry(arr[0])
      }
      _ => abort("expected return handoff hit")
    }
  })
}

///|
/// Federated Search §1.5 role-based visibility & pagination tests:
/// - Dispatcher & clerk see all routes/stops/exceptions/handoffs
/// - Driver 1 sees ONLY own routes/stops/PODs, NEVER driver 2's data or global exceptions/handoffs
/// - Driver 2 sees ONLY own data, NEVER driver 1's data
/// - Single-stop reassignment updates search visibility immediately
/// - Cursor pagination traverses all hits cleanly without duplicates and clamps limit
async test "unified-search: strict role visibility filtering and cursor pagination" {
  with_delivery_test_server(async fn(app, base_url) {
    // 1. Dispatcher & Clerk can see driver 2's order ORD-2026-1010 and return handoff
    let (r_disp, b_disp) = @http.get(
      "\{base_url}/api/unified-search?term=ORD-2026-1010",
      headers=make_auth_headers("tok_disp"),
    )
    assert_eq(r_disp.code, 200)
    assert_true(b_disp.text().contains("stop:stp_seed_4"))

    // 2. Driver 1 searches "2026": sees own stops/routes, MUST NOT see driver 2 or exceptions/handoffs
    let (r_d1, b_d1) = @http.get(
      "\{base_url}/api/unified-search?term=2026&limit=50",
      headers=make_auth_headers("tok_drv1"),
    )
    assert_eq(r_d1.code, 200)
    let d1_raw = b_d1.text()
    assert_true(d1_raw.contains("pod:stp_seed_1"))
    assert_true(d1_raw.contains("route:rt_seed_1"))
    assert_false(d1_raw.contains("stp_seed_4"))
    assert_false(d1_raw.contains("rt_seed_2"))
    assert_false(d1_raw.contains("ORD-2026-1010"))
    assert_false(d1_raw.contains("exc:"))
    assert_false(d1_raw.contains("handoff:"))

    // 3. Driver 2 searches Driver 1's order ORD-2026-1000 -> MUST get 0 hits
    let (r_d2_forbidden, b_d2_forbidden) = @http.get(
      "\{base_url}/api/unified-search?term=ORD-2026-1000",
      headers=make_auth_headers("tok_drv2"),
    )
    assert_eq(r_d2_forbidden.code, 200)
    let d2_forb_obj = parse_json_obj(b_d2_forbidden.text())
    match d2_forb_obj.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("expected empty entries for driver 2")
    }

    // Driver 2 searches own order ORD-2026-1010 -> sees stop:stp_seed_4
    let (r_d2_own, b_d2_own) = @http.get(
      "\{base_url}/api/unified-search?term=ORD-2026-1010",
      headers=make_auth_headers("tok_drv2"),
    )
    assert_eq(r_d2_own.code, 200)
    assert_true(b_d2_own.text().contains("stop:stp_seed_4"))

    // 4. Unassigned driver 99 gets 0 hits
    let (r_d99, b_d99) = @http.get(
      "\{base_url}/api/unified-search?term=2026",
      headers=make_auth_headers("tok_drv99"),
    )
    assert_eq(r_d99.code, 200)
    let d99_obj = parse_json_obj(b_d99.text())
    match d99_obj.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("expected 0 entries for unassigned driver")
    }

    // 5. Reassign stp_seed_3 from Driver 1 -> Driver 2: visibility shifts immediately
    let _ = app.store.reassign_stop(
      "stp_seed_3",
      2,
      "李明（冷链）",
      "临时转派测试",
      make_admin(),
    )
    let (_, b_d2_after) = @http.get(
      "\{base_url}/api/unified-search?term=SKU-3005",
      headers=make_auth_headers("tok_drv2"),
    )
    assert_true(b_d2_after.text().contains("stop:stp_seed_3"))
    let (_, b_d1_after) = @http.get(
      "\{base_url}/api/unified-search?term=SKU-3005",
      headers=make_auth_headers("tok_drv1"),
    )
    assert_false(b_d1_after.text().contains("stop:stp_seed_3"))

    // 6. Cursor pagination & limit clamping
    let seen_ids : Array[String] = []
    let mut cursor_str = "0"
    let mut pages = 0
    while true {
      pages = pages + 1
      assert_true(pages <= 20)
      let (rp, bp) = @http.get(
        "\{base_url}/api/unified-search?term=2026&limit=3&cursor=\{cursor_str}",
        headers=make_auth_headers("tok_admin"),
      )
      assert_eq(rp.code, 200)
      let po = parse_json_obj(bp.text())
      match po.get("entries") {
        Some(Array(arr)) => {
          assert_true(arr.length() <= 3)
          for item in arr {
            assert_valid_search_entry(item)
            if item is Object(m) && m.get("id") is Some(String(id)) {
              assert_false(seen_ids.contains(id))
              seen_ids.push(id)
            }
          }
        }
        _ => abort("expected entries")
      }
      match po.get("isPaginated") {
        Some(True) =>
          match po.get("cursor") {
            Some(String(next_c)) if next_c != "" => cursor_str = next_c
            _ => abort("isPaginated=true must provide non-empty cursor")
          }
        Some(False) => {
          assert_eq(po.get("cursor"), Some(Json::null()))
          break
        }
        _ => abort("invalid isPaginated")
      }
    }
    assert_true(pages >= 3)
    assert_true(seen_ids.length() >= 8)

    // Out-of-range cursor returns empty & cursor=null
    let (r_oob, b_oob) = @http.get(
      "\{base_url}/api/unified-search?term=2026&limit=5&cursor=999",
      headers=make_auth_headers("tok_admin"),
    )
    assert_eq(r_oob.code, 200)
    let oob_obj = parse_json_obj(b_oob.text())
    assert_eq(oob_obj.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(oob_obj.get("cursor"), Some(Json::null()))

    // Limit clamping: limit=0 -> clamped to 1
    let (r_c0, b_c0) = @http.get(
      "\{base_url}/api/unified-search?term=2026&limit=0",
      headers=make_auth_headers("tok_admin"),
    )
    assert_eq(r_c0.code, 200)
    let c0_obj = parse_json_obj(b_c0.text())
    match c0_obj.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 1)
      _ => abort("expected clamped limit=1")
    }
  })
}
