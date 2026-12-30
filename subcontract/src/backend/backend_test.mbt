///|
/// Unit tests verifying all PRD §03 & Batch 13 invariants for `subcontract`:
/// 1. Seed data (苏州精铣, SC-260418-07 1,000 pcs, DWG-BRKT-2.3, 600/400 boxes, 590/8/2 receipt, 10 closed scorecard orders)
/// 2. Box uniqueness & idempotent double-submit receipt + conflict on tampered box
/// 3. Quantity conservation (`ordered = shipped + remaining`, `shipped = ok + ng + short + pending`)
/// 4. Over-receipt exception without mutating original `shipped_qty`
/// 5. Drawing revision change request blocks shipping until vendor re-confirms
/// 6. Restricted vendor portal grant (SHA-256 digest only, single-order isolation, uniform 404 on revoke/invalid)
/// 7. Vendor contact RBAC scope isolation & quote hiding
/// 8. Idempotency-Key replay vs 409 payload conflict
/// 9. CSV UTF-8 BOM & formula injection neutralization
/// 10. Closed-order scorecard denominator unaffected by open orders

///|
fn make_admin() -> AuthUser {
  {
    userid: 1,
    nickname: "王工（管理员）",
    email: "admin@example.com",
    avatar: "",
    is_admin: true,
    is_planner: true,
    is_receiver: true,
    is_quality: true,
    is_vendor_contact: false,
    scoped_vendor_id: "",
    token: "tok_admin",
  }
}

///|
fn make_vendor_user(uid : Int32, name : String, vendor_id : String) -> AuthUser {
  {
    userid: uid,
    nickname: name,
    email: "vendor@example.com",
    avatar: "",
    is_admin: false,
    is_planner: false,
    is_receiver: false,
    is_quality: false,
    is_vendor_contact: true,
    scoped_vendor_id: vendor_id,
    token: "tok_vendor",
  }
}

///|
test "seed data and closed-10 scorecard denominator" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = make_admin()

  // Verify flagship order SC-260418-07
  let ord = store.get_sub_order_raw("SC-260418-07")
  assert_eq(ord.vendor_name, "苏州精铣")
  assert_eq(ord.drawing_code, "DWG-BRKT-2.3")
  assert_eq(ord.promised_date, "2026-04-25")
  assert_eq(ord.ordered_total, 1000L)
  assert_eq(ord.shipped_total, 1000L)
  assert_eq(ord.remaining_total, 0L)
  assert_eq(ord.received_ok_total, 590L)
  assert_eq(ord.received_ng_total, 8L)
  assert_eq(ord.short_total, 2L)
  assert_eq(ord.pending_total, 400L)

  // Strict conservation invariants
  assert_eq(ord.ordered_total, ord.shipped_total + ord.remaining_total)
  assert_eq(
    ord.shipped_total,
    ord.received_ok_total + ord.received_ng_total + ord.short_total + ord.pending_total,
  )

  // Two cartons 600 / 400
  let shps = store.list_shipments(admin, sub_order_id=ord.id)
  assert_eq(shps.length(), 2)

  // Scorecard denominator MUST be strictly 10 closed orders for 苏州精铣
  let cards = store.compute_vendor_scorecards(admin, vendor_id="vnd_szjx")
  assert_eq(cards.length(), 1)
  let sz = cards[0]
  assert_eq(sz.vendor_name, "苏州精铣")
  assert_eq(sz.closed_orders_count, 10)
  assert_eq(sz.on_time_orders_count, 9)
  assert_eq(sz.on_time_rate_pct, 90.0)
  assert_true(sz.active_orders_count >= 2)
}

///|
test "idempotent box receipt, conservation, and over-receipt exception" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = make_admin()

  // Create fresh 1,000-pc order
  let ord = store.create_sub_order(admin, {
    order_no: "SC-TEST-001",
    vendor_id: "vnd_szjx",
    factory_id: "FAC-SZ-01",
    factory_name: "深圳一厂",
    title: "铝合金支架测试批次",
    process_type: "CNC五轴精铣",
    drawing_code: "DWG-BRKT-2.3",
    drawing_version: "V2.3",
    watermark_enabled: true,
    quality_threshold: "AQL 0.65",
    packaging_spec: "两箱 600/400",
    promised_date: "2026-04-25",
    due_date: "2026-04-25",
    lines: [
      {
        part_code: "P-BRKT-T1",
        part_name: "铝合金支架",
        spec: "6061-T6",
        uom_code: "PCS",
        qty_precision: 0,
        ordered_qty: 1000L,
        notes: "",
      },
    ],
  })
  let _ = store.invite_sub_order(admin, ord.id, ord.version, "请确认交期")
  let confirmed = store.confirm_sub_order(
    admin, ord.id, 0, 1000L, "2026-04-25", "¥42/件", "按V2.3执行", 2.0,
  )
  assert_eq(confirmed.status, "confirmed")

  // Verify adding an open order did NOT alter 苏州精铣's closed_orders_count=10!
  let cards_mid = store.compute_vendor_scorecards(admin, vendor_id="vnd_szjx")
  assert_eq(cards_mid[0].closed_orders_count, 10)

  // Ship Box 1 (600 pcs)
  let b1 = store.create_shipment(admin, {
    sub_order_id: ord.id,
    sub_order_line_id: "",
    box_no: "BOX-T01",
    lot_no: "LOT-T01",
    shipped_qty: 600L,
    prod_date: "2026-04-21",
    tracking_no: "SF0001",
    carrier: "顺丰",
    auto_dispatch: true,
  })
  assert_eq(b1.shipped_qty, 600L)
  assert_eq(b1.pending_qty, 600L)

  // First receipt of Box 1: 590 ok / 8 ng / 2 short
  let (r1, replayed1) = store.create_receipt(admin, {
    sub_order_id: ord.id,
    shipment_id: b1.id,
    box_no: "BOX-T01",
    received_ok: 590L,
    received_ng: 8L,
    short_qty: 2L,
    exception_type: "shortage",
    exception_note: "实点598，短装2件",
  })
  assert_eq(replayed1, false)
  assert_eq(r1.received_ok, 590L)
  assert_eq(r1.received_ng, 8L)
  assert_eq(r1.short_qty, 2L)
  assert_eq(r1.shipped_qty, 600L)
  assert_eq(r1.has_exception, true)
  assert_eq(r1.exception_type, "shortage")

  // Second submit with SAME box_no & SAME quantities -> idempotent replay, NO double booking!
  let (r2, replayed2) = store.create_receipt(admin, {
    sub_order_id: ord.id,
    shipment_id: b1.id,
    box_no: "BOX-T01",
    received_ok: 590L,
    received_ng: 8L,
    short_qty: 2L,
    exception_type: "shortage",
    exception_note: "重复回调",
  })
  assert_eq(replayed2, true)
  assert_eq(r2.id, r1.id)

  let after_b1 = store.get_sub_order_raw(ord.id)
  assert_eq(after_b1.ordered_total, 1000L)
  assert_eq(after_b1.shipped_total, 600L)
  assert_eq(after_b1.remaining_total, 400L)
  assert_eq(after_b1.received_ok_total, 590L)
  assert_eq(after_b1.received_ng_total, 8L)
  assert_eq(after_b1.short_total, 2L)
  assert_eq(after_b1.pending_total, 0L)

  // Submitting SAME box_no with DIFFERENT quantities -> 409 Conflict
  let mut conflict_hit = false
  let _ = store.create_receipt(admin, {
    sub_order_id: ord.id,
    shipment_id: b1.id,
    box_no: "BOX-T01",
    received_ok: 600L,
    received_ng: 0L,
    short_qty: 0L,
    exception_type: "",
    exception_note: "",
  }) catch {
    e => {
      assert_eq(@plugin_kit.api_fail_status(e), 409)
      conflict_hit = true
      (r1, false)
    }
  }
  assert_true(conflict_hit)

  // Ship Box 2 (400 pcs) and test over-receipt (406 ok) -> over_qty=6, shipped_qty remains 400!
  let b2 = store.create_shipment(admin, {
    sub_order_id: ord.id,
    sub_order_line_id: "",
    box_no: "BOX-T02",
    lot_no: "LOT-T02",
    shipped_qty: 400L,
    prod_date: "2026-04-23",
    tracking_no: "SF0002",
    carrier: "顺丰",
    auto_dispatch: true,
  })
  let (r3, _) = store.create_receipt(admin, {
    sub_order_id: ord.id,
    shipment_id: b2.id,
    box_no: "BOX-T02",
    received_ok: 406L,
    received_ng: 0L,
    short_qty: 0L,
    exception_type: "",
    exception_note: "实点数超收6件",
  })
  assert_eq(r3.shipped_qty, 400L)
  assert_eq(r3.received_ok, 400L)
  assert_eq(r3.over_qty, 6L)
  assert_eq(r3.exception_type, "overage")
  assert_eq(r3.status, "exception_open")

  let after_b2 = store.get_sub_order_raw(ord.id)
  assert_eq(after_b2.ordered_total, after_b2.shipped_total + after_b2.remaining_total)
  assert_eq(
    after_b2.shipped_total,
    after_b2.received_ok_total + after_b2.received_ng_total + after_b2.short_total + after_b2.pending_total,
  )
  assert_eq(after_b2.status, "received")
}

///|
test "drawing change request requires vendor reconfirmation before shipping" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = make_admin()
  let vendor_sz = make_vendor_user(9001, "陈志强", "vnd_szjx")

  // SC-260422-18 is confirmed for 苏州精铣 with 300 remaining
  let ord = store.get_sub_order_raw("SC-260422-18")
  assert_eq(ord.pending_reconfirm, false)

  // Issue drawing revision CR V3.0 -> V3.1
  let cr = store.create_change_request(
    admin,
    ord.id,
    "drawing_revision",
    "V3.1",
    "连接座孔距公差收严至 ±0.01mm",
    "试装精度升级",
    ord.version,
  )
  assert_eq(cr.status, "pending_reconfirm")
  assert_eq(cr.new_drawing_version, "V3.1")

  let ord_pending = store.get_sub_order_raw(ord.id)
  assert_eq(ord_pending.pending_reconfirm, true)
  assert_eq(ord_pending.drawing_version, "V3.1")

  // Shipping MUST be blocked until vendor re-confirms
  let mut blocked = false
  let _ = store.create_shipment(vendor_sz, {
    sub_order_id: ord.id,
    sub_order_line_id: "",
    box_no: "BOX-BLOCKED",
    lot_no: "LOT-BLK",
    shipped_qty: 100L,
    prod_date: "2026-04-25",
    tracking_no: "SF999",
    carrier: "顺丰",
    auto_dispatch: true,
  }) catch {
    e => {
      assert_eq(@plugin_kit.api_fail_status(e), 409)
      blocked = true
      store.list_shipments(admin)[0]
    }
  }
  assert_true(blocked)

  // Vendor re-confirms V3.1
  let reconfirmed = store.confirm_sub_order(
    vendor_sz, ord.id, ord_pending.version, 300L, "2026-05-05", "", "确认按V3.1执行", 1.5,
  )
  assert_eq(reconfirmed.pending_reconfirm, false)

  // Now shipping succeeds
  let shp = store.create_shipment(vendor_sz, {
    sub_order_id: ord.id,
    sub_order_line_id: "",
    box_no: "BOX-OK-31",
    lot_no: "LOT-OK-31",
    shipped_qty: 150L,
    prod_date: "2026-04-26",
    tracking_no: "SF888",
    carrier: "顺丰",
    auto_dispatch: true,
  })
  assert_eq(shp.shipped_qty, 150L)
}

///|
test "vendor scope isolation, share grant hash-only, and uniform 404 on revoke" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = make_admin()
  let vendor_sz = make_vendor_user(9001, "陈志强", "vnd_szjx")

  // Vendor contact for 苏州精铣 sees only own orders, NEVER 无锡精密压铸
  let (sz_orders, _) = store.list_sub_orders(vendor_sz)
  for o in sz_orders {
    assert_eq(o.vendor_id, "vnd_szjx")
  }

  let mut cross_vendor_denied = false
  let _ = store.get_sub_order_detail(vendor_sz, "SC-260420-12") catch {
    e => {
      assert_eq(@plugin_kit.api_fail_status(e), 403)
      cross_vendor_denied = true
      Json::null()
    }
  }
  assert_true(cross_vendor_denied)

  // Active seeded demo token (ISO-sec format) works properly
  let seeded_portal = store.get_portal_payload("sc_demo_szjx_260418_07_active_token")
  assert_true(seeded_portal.stringify().contains("SC-260418-07"))

  // Create restricted share grant for SC-260418-07
  let raw_tok = "sc_test_secret_token_99887766"
  let (grant, plain) = store.create_share_grant(
    admin, "ord_sc_260418_07", "order_collaborate", 48, "", raw_tok,
  )
  assert_eq(plain, raw_tok)
  assert_eq(grant.status, "active")

  // Active portal access returns ONLY SC-260418-07 and hides vendorPriceNote
  let portal = store.get_portal_payload(raw_tok)
  let portal_str = portal.stringify()
  assert_true(portal_str.contains("SC-260418-07"))
  assert_true(!portal_str.contains("SC-260420-12"))
  assert_true(!portal_str.contains("42.50"))

  // Revoke grant -> MUST return exact same 404 message as nonexistent token
  let revoked = store.revoke_share_grant(admin, grant.id)
  assert_eq(revoked.status, "revoked")

  let mut revoked_msg = ""
  let mut missing_msg = ""
  let _ = store.get_portal_payload(raw_tok) catch {
    e => {
      assert_eq(@plugin_kit.api_fail_status(e), 404)
      revoked_msg = @plugin_kit.api_fail_message(e)
      Json::null()
    }
  }
  let _ = store.get_portal_payload("sc_nonexistent_token_0000") catch {
    e => {
      assert_eq(@plugin_kit.api_fail_status(e), 404)
      missing_msg = @plugin_kit.api_fail_message(e)
      Json::null()
    }
  }
  assert_eq(revoked_msg, missing_msg)
  assert_true(revoked_msg != "")
}

///|
test "idempotency key conflict and csv formula injection defense" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = make_admin()

  // Idempotency replay vs 409 conflict
  store.save_idempotency("idem-1", "POST", "/api/sub-orders", 1, "hashA", 201, "{\"ok\":true}")
  match store.check_idempotency("idem-1", "hashA") {
    Some((st, body)) => {
      assert_eq(st, 201)
      assert_eq(body, "{\"ok\":true}")
    }
    None => fail("expected idempotent hit")
  }
  let mut idem_conflict = false
  let _ = store.check_idempotency("idem-1", "hashB") catch {
    e => {
      assert_eq(@plugin_kit.api_fail_status(e), 409)
      idem_conflict = true
      None
    }
  }
  assert_true(idem_conflict)

  // CSV formula neutralization
  assert_eq(csv_safe_cell("=HYPERLINK(\"http://evil\")"), "'=HYPERLINK(\"\"http://evil\"\")" |> fn(s) { "\"\{s}\"" })
  assert_eq(csv_safe_cell("+1+2"), "'+1+2")
  assert_eq(csv_safe_cell("-cmd"), "'-cmd")
  assert_eq(csv_safe_cell("@SUM(A1)"), "'@SUM(A1)")

  // UTF-8 BOM present on CSV export and vendor export strips price column
  let csv_admin = store.export_sub_orders_csv(admin)
  assert_true(csv_admin.has_prefix("\uFEFF"))
  assert_true(csv_admin.contains("内部核价备注"))

  let vendor_sz = make_vendor_user(9001, "陈志强", "vnd_szjx")
  let csv_vendor = store.export_sub_orders_csv(vendor_sz)
  assert_true(csv_vendor.has_prefix("\uFEFF"))
  assert_true(!csv_vendor.contains("内部核价备注"))
  assert_true(!csv_vendor.contains("无锡精密压铸"))
}

///|
fn parse_test_json_obj(raw : String) -> Map[String, Json] {
  let j = @json.parse(raw) catch {
    e => abort("Invalid JSON in test: \{e}\nraw=\{raw}")
  }
  match j {
    Object(m) => m
    _ => abort("Expected JSON object, got: \{raw}")
  }
}

///|
fn test_bearer_headers(
  token : String,
  lang? : String,
) -> Map[@http.CaseInsensitiveString, String] {
  let h : Map[@http.CaseInsensitiveString, String] = Map([])
  h[@http.CaseInsensitiveString("Authorization")] = "Bearer \{token}"
  if lang is Some(l) {
    h[@http.CaseInsensitiveString("Accept-Language")] = l
  }
  h
}

///|
async fn with_subcontract_test_server(
  run : async (@subcontract_server.AppState, String) -> Unit,
) -> Unit {
  let tmp = @fs.tmpdir(prefix="subcontract_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })
  let sdir = "\{tmp}/public"
  let udir = "\{tmp}/uploads"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(udir, permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file(
    "\{sdir}/index.html",
    "<!doctype html><html><body>Subcontract SPA</body></html>",
  )

  let config : @subcontract_server.AppConfig = {
    db_path: "\{tmp}/subcontract.db",
    uploads_dir: udir,
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "subcontract",
    app_secret: "",
    admin_user_ids: [1],
    planner_user_ids: [],
    receiver_user_ids: [],
    quality_user_ids: [],
    vendor_contact_user_ids: [9001],
    skip_seed: false,
    version: @subcontract_server.APP_VERSION,
    dev_bypass_auth: false,
  }
  let app = @subcontract_server.AppState::init(config)
  defer app.close()
  app.set_auth_hook(
    Some(tok => {
      if tok == "admin-token" {
        Some(make_admin())
      } else if tok == "vendor-sz-token" {
        Some(make_vendor_user(9001, "陈志强", "vnd_szjx"))
      } else if tok == "vendor-unscoped-token" {
        Some(make_vendor_user(9099, "未绑定外协", ""))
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
fn assert_valid_search_entry(entry_json : Json) -> Unit raise {
  guard entry_json is Object(m) else { abort("entry must be object") }
  guard m.get("id") is Some(String(id)) && id != "" else {
    abort("missing entry.id")
  }
  guard m.get("title") is Some(String(title)) && title != "" else {
    abort("missing entry.title")
  }
  guard m.get("desc") is Some(String(_)) else { abort("missing entry.desc") }
  guard m.get("activity") is Some(String(_)) else {
    abort("missing entry.activity")
  }
  guard m.get("icon") is Some(String(_)) else { abort("missing entry.icon") }
  guard m.get("tags") is Some(Array(tags)) else { abort("missing entry.tags") }
  assert_true(tags.length() <= 3)
  for tag in tags {
    guard tag is Object(tm) else { abort("tag must be object") }
    guard tm.get("name") is Some(String(tn)) && tn != "" else {
      abort("tag.name required")
    }
    guard tm.get("tone") is Some(String(tone)) else {
      abort("tag.tone required")
    }
    assert_true(
      tone == "success" ||
      tone == "danger" ||
      tone == "warning" ||
      tone == "info" ||
      tone == "muted",
    )
  }
  guard m.get("open") is Some(Object(om)) else { abort("missing entry.open") }
  assert_eq(om.get("key"), Some(Json::string("home")))
  guard om.get("query") is Some(Object(qm)) else {
    abort("missing entry.open.query")
  }
  for _, v in qm {
    let is_flat = match v {
      String(_) | Number(_) | True | False => true
      _ => false
    }
    assert_true(is_flat)
  }
}

///|
async test "unified-search HTTP 401, keyword hits, pagination, q fallback, en lang, and RBAC isolation" {
  with_subcontract_test_server((_app, base_url) => {
    // 1. Unauthenticated request MUST return 401
    let (r401, _) = @http.get("\{base_url}/api/unified-search?term=SC-260418-07")
    assert_eq(r401.code, 401)
    let (r401_bad, _) = @http.get(
      "\{base_url}/api/unified-search?term=SC-260418-07",
      headers=test_bearer_headers("invalid-token"),
    )
    assert_eq(r401_bad.code, 401)

    // 2. Empty term returns empty entries & isPaginated=false & cursor=null
    let (r_empty, b_empty) = @http.get(
      "\{base_url}/api/unified-search?term=",
      headers=test_bearer_headers("admin-token"),
    )
    assert_eq(r_empty.code, 200)
    let empty_obj = parse_test_json_obj(b_empty.text())
    assert_eq(empty_obj.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(empty_obj.get("cursor"), Some(Json::null()))
    match empty_obj.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("expected entries array")
    }

    // 3. Keyword hit on flagship order, shipment, receipt, quality & vendor (with `q` fallback)
    let (r_hit, b_hit) = @http.get(
      "\{base_url}/api/unified-search?q=SC-260418-07&limit=20",
      headers=test_bearer_headers("admin-token", lang="zh-CN"),
    )
    assert_eq(r_hit.code, 200)
    let hit_text = b_hit.text()
    // Internal unit pricing MUST NOT appear in unified search results
    assert_true(!hit_text.contains("42.50"))
    let hit_obj = parse_test_json_obj(hit_text)
    let hit_entries = match hit_obj.get("entries") {
      Some(Array(arr)) => arr
      _ => abort("expected entries array")
    }
    assert_true(hit_entries.length() >= 4)
    for e in hit_entries {
      assert_valid_search_entry(e)
    }
    // Exact order_no match should rank first
    guard hit_entries[0] is Object(first_m) else { abort("first entry object") }
    assert_eq(first_m.get("id"), Some(Json::string("ord_sc_260418_07")))

    // 4. Vendor keyword hit (English Accept-Language)
    let (r_en, b_en) = @http.get(
      "\{base_url}/api/unified-search?term=VND-SZ-01&limit=10",
      headers=test_bearer_headers("admin-token", lang="en-US"),
    )
    assert_eq(r_en.code, 200)
    let en_text = b_en.text()
    assert_true(en_text.contains("Vendor"))
    assert_true(en_text.contains("Grade A"))
    let en_obj = parse_test_json_obj(en_text)
    match en_obj.get("entries") {
      Some(Array(arr)) => {
        assert_true(arr.length() >= 1)
        assert_valid_search_entry(arr[0])
      }
      _ => abort("expected vendor hit")
    }

    // 5. Pagination cursor test (`term=SC-26` matches > 10 orders)
    let (r_p1, b_p1) = @http.get(
      "\{base_url}/api/unified-search?term=SC-26&limit=3&cursor=0",
      headers=test_bearer_headers("admin-token"),
    )
    assert_eq(r_p1.code, 200)
    let p1 = parse_test_json_obj(b_p1.text())
    assert_eq(p1.get("isPaginated"), Some(Json::boolean(true)))
    assert_eq(p1.get("cursor"), Some(Json::string("3")))
    let p1_arr = match p1.get("entries") {
      Some(Array(arr)) => arr
      _ => abort("expected page 1 entries")
    }
    assert_eq(p1_arr.length(), 3)

    let (r_p2, b_p2) = @http.get(
      "\{base_url}/api/unified-search?term=SC-26&limit=3&cursor=3",
      headers=test_bearer_headers("admin-token"),
    )
    assert_eq(r_p2.code, 200)
    let p2 = parse_test_json_obj(b_p2.text())
    let p2_arr = match p2.get("entries") {
      Some(Array(arr)) => arr
      _ => abort("expected page 2 entries")
    }
    assert_eq(p2_arr.length(), 3)
    // Page 1 and Page 2 must not overlap
    let p1_ids : Map[String, Bool] = Map([])
    for e in p1_arr {
      if e is Object(m) && m.get("id") is Some(String(id)) {
        p1_ids[id] = true
      }
    }
    for e in p2_arr {
      if e is Object(m) && m.get("id") is Some(String(id)) {
        assert_true(!p1_ids.contains(id))
      }
    }

    // 6. RBAC vendor scope isolation & no price-note search oracle
    let (r_vnd, b_vnd) = @http.get(
      "\{base_url}/api/unified-search?term=SC-26&limit=50",
      headers=test_bearer_headers("vendor-sz-token"),
    )
    assert_eq(r_vnd.code, 200)
    let vnd_text = b_vnd.text()
    assert_true(vnd_text.contains("SC-260418-07"))
    assert_true(!vnd_text.contains("SC-260420-12"))
    assert_true(!vnd_text.contains("无锡精密压铸"))
    assert_true(!vnd_text.contains("42.50"))

    // Searching by internal price note MUST yield 0 hits
    let (r_price, b_price) = @http.get(
      "\{base_url}/api/unified-search?term=42.50&limit=10",
      headers=test_bearer_headers("vendor-sz-token"),
    )
    assert_eq(r_price.code, 200)
    let price_obj = parse_test_json_obj(b_price.text())
    match price_obj.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("expected empty entries for price query")
    }

    // Unscoped vendor user sees 0 records
    let (r_unscoped, b_unscoped) = @http.get(
      "\{base_url}/api/unified-search?term=SC-26&limit=10",
      headers=test_bearer_headers("vendor-unscoped-token"),
    )
    assert_eq(r_unscoped.code, 200)
    let unscoped_obj = parse_test_json_obj(b_unscoped.text())
    match unscoped_obj.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("expected empty entries for unscoped vendor")
    }
  })
}
