///|
/// Automated unit and release-blocking tests for Returns & RMA backend.
/// Covers all 5 mandatory blocking cases + discount tail-cent math + public portal security + CSV import.

///|
fn make_admin_user() -> @returns_server.AuthUser {
  {
    userid: 1,
    nickname: "管理员",
    email: "admin@example.com",
    avatar: "",
    is_admin: true,
    is_support: true,
    is_warehouse: true,
    is_finance: true,
    is_qc: true,
    token: "tok_admin",
  }
}

///|
fn make_create_rma_body(
  order_id : String,
  order_line_id : String,
  qty : Int32,
  request_type~ : String = "return_refund",
  expected_parcels~ : Int32 = 1,
) -> Map[String, Json] {
  let line : Map[String, Json] = Map([])
  line["orderLineId"] = Json::string(order_line_id)
  line["requestedQty"] = Json::number(qty.to_double())
  line["remedyType"] = Json::string(
    if request_type == "exchange" { "exchange" } else { "refund" },
  )
  let body : Map[String, Json] = Map([])
  body["orderId"] = Json::string(order_id)
  body["requestType"] = Json::string(request_type)
  body["reasonCode"] = Json::string("quality_defect")
  body["reasonDetail"] = Json::string("自动化阻断测试")
  body["expectedParcelCount"] = Json::number(expected_parcels.to_double())
  body["lines"] = Json::array([Json::object(line)])
  body
}

///|
/// Blocking Case 1:
/// Quota conservation: original purchase 3 units, 1 settled, 1 in-flight ->
/// requesting 2 MUST be rejected (409 QUOTA_EXCEEDED), requesting 1 succeeds;
/// cancelling the in-flight RMA IMMEDIATELY restores quota by +1!
test "blocking 1: quota conservation 3 bought - 1 settled - 1 in-flight = 1 eligible, cancel restores immediately" {
  let store = @returns_server.Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = make_admin_user()

  // Seeded ORD-202612-3003 (ol_3003_1): fulfilled=3, settled=1 (rma_3003_a), in_flight=1 (rma_3003_b)
  let ol_before = store.get_order_line_by_id("ol_3003_1").unwrap()
  assert_eq(ol_before.fulfilled_qty, 3)
  assert_eq(ol_before.settled_qty, 1)
  assert_eq(ol_before.in_flight_qty, 1)
  assert_eq(ol_before.eligible_qty, 1)

  // Attempting to request 2 units MUST fail with 409 Conflict (QUOTA_EXCEEDED)
  let over_res : Result[
    (@returns_server.RmaRecord, Array[@returns_server.RmaLineRecord]),
    @plugin_kit.ApiFail,
  ] = try
    Ok(store.create_rma(make_create_rma_body("ord_3003", "ol_3003_1", 2), 1, "管理员"))
  catch {
    e => Err(e)
  }
  match over_res {
    Err(@plugin_kit.Conflict(code, _)) => assert_eq(code, "QUOTA_EXCEEDED")
    _ => fail("Expected 409 QUOTA_EXCEEDED when requesting 2 units with only 1 eligible")
  }

  // Requesting 1 unit MUST succeed
  let (rma_ok, lines_ok) = store.create_rma(
    make_create_rma_body("ord_3003", "ol_3003_1", 1),
    1,
    "管理员",
  )
  assert_eq(lines_ok.length(), 1)
  assert_eq(lines_ok[0].requested_qty, 1)
  // Tail cent check! 3 units @ ¥100.00 (10000 cents): 1st=3333, 2nd=3333, 3rd=3334!
  assert_eq(lines_ok[0].allocated_refund_cap_cents, 3334L)

  // Now eligible_qty MUST be 0
  let ol_zero = store.get_order_line_by_id("ol_3003_1").unwrap()
  assert_eq(ol_zero.eligible_qty, 0)

  // Cancelling the in-flight RMA rma_3003_b MUST immediately restore eligible_qty to 1
  let _ = store.cancel_rma("rma_3003_b", "客户取消在途申请", admin.userid, admin.nickname)
  let ol_restored = store.get_order_line_by_id("ol_3003_1").unwrap()
  assert_eq(ol_restored.in_flight_qty, 1) // only rma_ok remains in-flight
  assert_eq(ol_restored.eligible_qty, 1)

  // Also cancel rma_ok -> eligible_qty becomes 2 (3 - 1 settled = 2)
  let _ = store.cancel_rma(rma_ok.id, "测试释放", admin.userid, admin.nickname)
  let ol_two = store.get_order_line_by_id("ol_3003_1").unwrap()
  assert_eq(ol_two.eligible_qty, 2)
}

///|
/// Blocking Case 2:
/// Multi-parcel (2 packages): when only 1 of 2 parcels is received & inspected,
/// full RMA refund MUST be blocked with 409 PARCEL_INCOMPLETE;
/// partial refund strictly for the 1 inspected & passed unit succeeds!
test "blocking 2: 2 parcels with only 1 received blocks full refund, allows partial inspected refund" {
  let store = @returns_server.Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = make_admin_user()

  // Seeded rma_2002: expected 2 parcels, pcl_2002_1 arrived & inspected (1 of 2 units passed), pcl_2002_2 still in transit
  let preview = store.preview_refund("rma_2002", scope="full")
  assert_eq(preview.can_full_refund, false)
  assert_eq(preview.expected_parcel_count, 2)
  assert_eq(preview.received_parcel_count, 1)
  // 2 units @ ¥1,400.00 (140_000 cents) -> 1 passed unit = ¥700.00 (70_000 cents)
  assert_eq(preview.item_refund_cents, 70_000L)

  // Attempting full refund (scope="full", ¥1,400.00) MUST be blocked with 409 PARCEL_INCOMPLETE
  let full_body : Map[String, Json] = Map([])
  full_body["rmaId"] = Json::string("rma_2002")
  full_body["scope"] = Json::string("full")
  full_body["receiptNo"] = Json::string("RF-BLOCK-FULL-01")
  full_body["itemAmountCents"] = Json::number(140_000.0)
  let full_res : Result[@returns_server.RefundReceiptRecord, @plugin_kit.ApiFail] = try
    Ok(store.record_refund_receipt(full_body, admin))
  catch {
    e => Err(e)
  }
  match full_res {
    Err(@plugin_kit.Conflict(code, _)) => assert_eq(code, "PARCEL_INCOMPLETE")
    _ => fail("Expected 409 PARCEL_INCOMPLETE when requesting full refund with 1/2 parcels arrived")
  }

  // Attempting inspected_only with amount > 70_000 (say 140_000) MUST also be blocked!
  let over_partial_body : Map[String, Json] = Map([])
  over_partial_body["rmaId"] = Json::string("rma_2002")
  over_partial_body["scope"] = Json::string("inspected_only")
  over_partial_body["receiptNo"] = Json::string("RF-BLOCK-OVER-02")
  over_partial_body["itemAmountCents"] = Json::number(140_000.0)
  let over_partial_res : Result[@returns_server.RefundReceiptRecord, @plugin_kit.ApiFail] = try
    Ok(store.record_refund_receipt(over_partial_body, admin))
  catch {
    e => Err(e)
  }
  match over_partial_res {
    Err(@plugin_kit.Conflict(_, _)) => ()
    _ => fail("Expected 409 when partial refund exceeds inspected cap")
  }

  // Partial refund strictly for the 1 inspected unit (70_000 cents) MUST succeed,
  // and RMA must NOT be marked completed yet because parcel 2 has not arrived!
  let partial_body : Map[String, Json] = Map([])
  partial_body["rmaId"] = Json::string("rma_2002")
  partial_body["scope"] = Json::string("inspected_only")
  partial_body["receiptNo"] = Json::string("RF-PARTIAL-2002-P1")
  partial_body["itemAmountCents"] = Json::number(70_000.0)
  let rec = store.record_refund_receipt(partial_body, admin)
  assert_eq(rec.total_amount_cents, 70_000L)

  let rma_after = store.get_rma_by_id("rma_2002").unwrap()
  assert_true(rma_after.status != "completed")
  assert_eq(rma_after.total_refunded_cents, 70_000L)
}

///|
/// Blocking Case 3:
/// Exchange out-of-stock conversion to refund -> creates refund remedy and STRICTLY FORBIDS
/// shipping a replacement afterward (NO DOUBLE COMPENSATION).
/// Conversely, once a replacement is shipped, converting to refund or recording refund is FORBIDDEN!
test "blocking 3: exchange OOS conversion to refund strictly forbids double compensation" {
  let store = @returns_server.Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = make_admin_user()

  // Seeded rma_4004 / rl_4004_1 is an inspected exchange line (pending_replacement)
  // Step A: Direct refund BEFORE conversion MUST be forbidden (409 DOUBLE_REMEDY_FORBIDDEN)
  let pre_ref : Map[String, Json] = Map([])
  pre_ref["rmaId"] = Json::string("rma_4004")
  pre_ref["rmaLineId"] = Json::string("rl_4004_1")
  pre_ref["receiptNo"] = Json::string("RF-EXCH-PRE")
  pre_ref["itemAmountCents"] = Json::number(60_000.0)
  let pre_res : Result[@returns_server.RefundReceiptRecord, @plugin_kit.ApiFail] = try
    Ok(store.record_refund_receipt(pre_ref, admin))
  catch {
    e => Err(e)
  }
  match pre_res {
    Err(@plugin_kit.Conflict(code, _)) => assert_eq(code, "DOUBLE_REMEDY_FORBIDDEN")
    _ => fail("Expected 409 DOUBLE_REMEDY_FORBIDDEN before converting exchange to refund")
  }

  // Step B: Convert exchange line to refund due to out-of-stock
  let (conv_line, conv_rem) = store.convert_exchange_to_refund(
    "rl_4004_1",
    "炭黑 L 码全仓缺货，经客户同意转为退款",
    admin,
  )
  assert_eq(conv_line.remedy_type, "refund")
  assert_eq(conv_line.remedy_locked_mode, "refund")
  assert_eq(conv_rem.remedy_kind, "refund")
  assert_eq(conv_rem.total_refund_cents, 60_000L)

  // Step C: Attempting to ship a replacement on the converted line MUST fail with 409 DOUBLE_REMEDY_FORBIDDEN!
  let ship_body : Map[String, Json] = Map([])
  ship_body["rmaLineId"] = Json::string("rl_4004_1")
  ship_body["carrier"] = Json::string("顺丰速运")
  ship_body["trackingNo"] = Json::string("SF-DOUBLE-BLOCK")
  let ship_res : Result[@returns_server.ReplacementShipmentRecord, @plugin_kit.ApiFail] = try
    Ok(store.ship_replacement(ship_body, admin))
  catch {
    e => Err(e)
  }
  match ship_res {
    Err(@plugin_kit.Conflict(code, _)) => assert_eq(code, "DOUBLE_REMEDY_FORBIDDEN")
    _ => fail("Expected 409 DOUBLE_REMEDY_FORBIDDEN when attempting replacement after OOS refund conversion")
  }

  // Step D: Recording the single refund receipt succeeds!
  let ok_ref : Map[String, Json] = Map([])
  ok_ref["rmaId"] = Json::string("rma_4004")
  ok_ref["rmaLineId"] = Json::string("rl_4004_1")
  ok_ref["receiptNo"] = Json::string("RF-OOS-4004-01")
  ok_ref["itemAmountCents"] = Json::number(60_000.0)
  let rec = store.record_refund_receipt(ok_ref, admin)
  assert_eq(rec.total_amount_cents, 60_000L)

  // Step E: Reverse test — fresh exchange RMA that gets shipped FIRST cannot be converted or refunded!
  let (ex_rma, ex_lines) = store.create_rma(
    make_create_rma_body("ord_1000", "ol_1000_1", 1, request_type="exchange"),
    1,
    "管理员",
  )
  let _ = store.review_rma(ex_rma.id, "approve", "ok", "", 1, admin)
  let ins_body : Map[String, Json] = Map([])
  ins_body["rmaLineId"] = Json::string(ex_lines[0].id)
  ins_body["expectedQty"] = Json::number(1.0)
  ins_body["actualQty"] = Json::number(1.0)
  ins_body["passedQty"] = Json::number(1.0)
  ins_body["disposition"] = Json::string("restock")
  let _ = store.record_inspection(ins_body, admin)

  let ship2 : Map[String, Json] = Map([])
  ship2["rmaLineId"] = Json::string(ex_lines[0].id)
  ship2["carrier"] = Json::string("京东物流")
  ship2["trackingNo"] = Json::string("JD-EXCH-OK-01")
  let shipped = store.ship_replacement(ship2, admin)
  assert_eq(shipped.status, "shipped")

  // Now attempting to convert shipped exchange to refund MUST fail with 409 DOUBLE_REMEDY_FORBIDDEN!
  let conv_after : Result[
    (@returns_server.RmaLineRecord, @returns_server.RemedyRecord),
    @plugin_kit.ApiFail,
  ] = try
    Ok(store.convert_exchange_to_refund(ex_lines[0].id, "企图双赔", admin))
  catch {
    e => Err(e)
  }
  match conv_after {
    Err(@plugin_kit.Conflict(code, _)) => assert_eq(code, "DOUBLE_REMEDY_FORBIDDEN")
    _ => fail("Expected 409 DOUBLE_REMEDY_FORBIDDEN after replacement shipped")
  }
}

///|
/// Blocking Case 4:
/// Duplicate refund receipt number (`receipt_no`) MUST only be accepted once;
/// second submission returns 409 DUPLICATE_REFUND_RECEIPT!
/// Also verifies Batch 10 integration order ORD-202612-1000 (¥1,000 -> ¥100 refund).
test "blocking 4: duplicate refund receipt_no rejected with 409 & batch-10 1000->100 case" {
  let store = @returns_server.Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = make_admin_user()

  // Batch 10 integration order ORD-202612-1000: ¥1,000.00 net paid, RMA-202612-0001 returning 1 unit = ¥100.00 (10_000 cents)
  let preview = store.preview_refund("rma_1000", scope="full")
  assert_eq(preview.can_full_refund, true)
  assert_eq(preview.item_refund_cents, 10_000L)

  let b1 : Map[String, Json] = Map([])
  b1["rmaId"] = Json::string("rma_1000")
  b1["scope"] = Json::string("full")
  b1["receiptNo"] = Json::string("RF-BATCH10-100")
  b1["itemAmountCents"] = Json::number(10_000.0)
  let r1 = store.record_refund_receipt(b1, admin)
  assert_eq(r1.total_amount_cents, 10_000L)

  // Submitting the exact same receipt_no again (even case-variant!) MUST return 409 DUPLICATE_REFUND_RECEIPT
  let b2 : Map[String, Json] = Map([])
  b2["rmaId"] = Json::string("rma_1000")
  b2["receiptNo"] = Json::string("rf-batch10-100")
  b2["itemAmountCents"] = Json::number(100.0)
  let dup_res : Result[@returns_server.RefundReceiptRecord, @plugin_kit.ApiFail] = try
    Ok(store.record_refund_receipt(b2, admin))
  catch {
    e => Err(e)
  }
  match dup_res {
    Err(@plugin_kit.Conflict(code, _)) => assert_eq(code, "DUPLICATE_REFUND_RECEIPT")
    _ => fail("Expected 409 DUPLICATE_REFUND_RECEIPT on duplicate receipt_no")
  }
}

///|
/// Blocking Case 5:
/// Discount tail-cent integer allocation & cumulative refund cap:
/// Order discount distributed via Largest Remainder sums strictly to total discount;
/// Partial returns across 3 units of 10,000 cents allocate 3333 + 3333 + 3334 = 10,000 cents;
/// Refunding even 1 cent over original net paid is blocked!
test "blocking 5: integer-cent discount tail allocation & cumulative refund never exceeds net paid" {
  // 1. Order-level promo discount ¥10.00 (1000 cents) across 3 equal ¥100 lines -> 334 + 333 + 333 = 1000
  let alloc = @returns_server.allocate_discount_cents(
    1000L,
    [10_000L, 10_000L, 10_000L],
  )
  assert_eq(alloc.length(), 3)
  assert_eq(alloc[0], 334L)
  assert_eq(alloc[1], 333L)
  assert_eq(alloc[2], 333L)
  assert_eq(alloc[0] + alloc[1] + alloc[2], 1000L)

  // 2. Cumulative unit boundary refund cap for 10,000 cents across 3 units
  let u1 = @returns_server.compute_line_refund_cap_cents(10_000L, 3, 0, 1)
  let u2 = @returns_server.compute_line_refund_cap_cents(10_000L, 3, 1, 1)
  let u3 = @returns_server.compute_line_refund_cap_cents(10_000L, 3, 2, 1)
  assert_eq(u1, 3333L)
  assert_eq(u2, 3333L)
  assert_eq(u3, 3334L)
  assert_eq(u1 + u2 + u3, 10_000L)

  // 3. Server-side enforcement: trying to refund 10_001 cents on rma_1000 (cap 10_000) MUST fail!
  let store = @returns_server.Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = make_admin_user()
  let over_cap : Map[String, Json] = Map([])
  over_cap["rmaId"] = Json::string("rma_1000")
  over_cap["receiptNo"] = Json::string("RF-OVER-1CENT")
  over_cap["itemAmountCents"] = Json::number(10_001.0)
  let res : Result[@returns_server.RefundReceiptRecord, @plugin_kit.ApiFail] = try
    Ok(store.record_refund_receipt(over_cap, admin))
  catch {
    e => Err(e)
  }
  match res {
    Err(@plugin_kit.Conflict(code, _)) => assert_eq(code, "REFUND_CAP_EXCEEDED")
    _ => fail("Expected 409 REFUND_CAP_EXCEEDED when exceeding net cap by 1 cent")
  }
}

///|
/// Security & Portal test:
/// - Looking up by order_no alone (empty verify_code) MUST fail with 401!
/// - Revoking invite token immediately invalidates both token and active invite session!
/// - Public JSON projection NEVER contains internal_notes!
/// - `RETURNS_SKIP_SEED=true` starts cleanly with empty database!
test "security: portal auth, invite revocation, public projection & skip_seed" {
  let empty_store = @returns_server.Store::open(":memory:", skip_seed=true)
  defer empty_store.close()
  assert_eq(empty_store.list_policies().length(), 0)
  assert_eq(empty_store.list_rmas().length(), 0)

  let store = @returns_server.Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = make_admin_user()

  // Order-only lookup (missing verify code) MUST fail
  let no_code : Result[@returns_server.OrderRecord, @plugin_kit.ApiFail] = try
    Ok(store.verify_order_lookup("ORD-202612-1000", ""))
  catch {
    e => Err(e)
  }
  match no_code {
    Err(@plugin_kit.Unauthorized(_)) => ()
    _ => fail("Order lookup without verification code MUST be rejected")
  }

  // Wrong verify code MUST fail
  let bad_code : Result[@returns_server.OrderRecord, @plugin_kit.ApiFail] = try
    Ok(store.verify_order_lookup("ORD-202612-1000", "000000"))
  catch {
    e => Err(e)
  }
  match bad_code {
    Err(@plugin_kit.Unauthorized(_)) => ()
    _ => fail("Wrong verification code MUST be rejected")
  }

  // Valid order + verify code succeeds
  let ok_ord = store.verify_order_lookup("ORD-202612-1000", "881000")
  assert_eq(ok_ord.order_no, "ORD-202612-1000")

  // Invite token -> session -> revoke -> session invalidated
  let inv_ord = store.verify_invite_token("inv_demo_1000_batch10")
  assert_eq(inv_ord.id, "ord_1000")
  store.create_portal_session(inv_ord.id, "sess_test_token_123", "invite")
  let _ = store.resolve_portal_session("sess_test_token_123")
  let _ = store.revoke_order_invite(inv_ord.id, admin)
  let after_revoke : Result[@returns_server.OrderRecord, @plugin_kit.ApiFail] = try
    Ok(store.resolve_portal_session("sess_test_token_123"))
  catch {
    e => Err(e)
  }
  match after_revoke {
    Err(@plugin_kit.Unauthorized(_)) => ()
    _ => fail("Revoked invite session MUST be invalidated immediately")
  }

  // Public RMA JSON must NOT expose internalNotes
  let rma = store.get_rma_by_id("rma_1000").unwrap()
  let pub_json = rma.to_json(public_safe=true)
  match pub_json {
    Object(m) => assert_eq(m.get("internalNotes"), None)
    _ => fail("Expected JSON object")
  }
}

///|
/// CSV BOM import test with order-level discount allocation.
test "csv import: UTF-8 BOM order import with discount allocation" {
  let store = @returns_server.Store::open(":memory:", skip_seed=true)
  defer store.close()
  let admin = make_admin_user()

  let csv = "\u{FEFF}order_no,channel,customer_name,customer_contact,verify_code,delivered_at,shipping_paid_yuan,order_discount_yuan,sku,item_name,variant,category,fulfilled_qty,gross_yuan,is_gift,bundle_group,serial_required\r\n" +
    "ORD-CSV-01,direct,张三,13800001111,998877,2026-12-28,10.00,10.00,SKU-A,商品A,默认,general,1,100.00,false,,false\r\n" +
    "ORD-CSV-01,direct,张三,13800001111,998877,2026-12-28,10.00,10.00,SKU-B,商品B,默认,general,1,100.00,false,,false\r\n"
  let res = store.import_orders_csv(csv, admin)
  match res {
    Object(m) => {
      assert_eq(@returns_server.json_int(m, "importedOrders", 0), 1)
      assert_eq(@returns_server.json_int(m, "importedLines", 0), 2)
    }
    _ => fail("Expected JSON object")
  }
  let ord = store.get_order_by_id("ORD-CSV-01").unwrap()
  let lines = store.list_order_lines(ord.id)
  assert_eq(lines.length(), 2)
  // 1000 cents discount split equally across 2 lines of 10000 -> 500 each -> net 9500 each
  assert_eq(lines[0].discount_cents, 500L)
  assert_eq(lines[0].net_paid_cents, 9500L)
  assert_eq(lines[1].discount_cents, 500L)
  assert_eq(lines[1].net_paid_cents, 9500L)
}

///|
fn assert_valid_returns_search_entry(entry : Json) -> Unit raise {
  match entry {
    Object(m) => {
      assert_true(@returns_server.json_str(m, "id", "") != "")
      assert_true(@returns_server.json_str(m, "title", "") != "")
      assert_true(m.get("desc") is Some(String(_)))
      assert_true(m.get("activity") is Some(String(_)))
      assert_true(m.get("icon") is Some(String(_)))
      match m.get("tags") {
        Some(Array(tags)) => {
          assert_true(tags.length() <= 3)
          for t in tags {
            match t {
              Object(tm) => {
                assert_true(@returns_server.json_str(tm, "name", "") != "")
                let tone = @returns_server.json_str(tm, "tone", "")
                assert_true(
                  tone == "success" ||
                  tone == "danger" ||
                  tone == "warning" ||
                  tone == "info" ||
                  tone == "muted",
                )
              }
              _ => fail("tag must be object")
            }
          }
        }
        _ => fail("tags must be array")
      }
      match m.get("open") {
        Some(Object(om)) => {
          assert_eq(@returns_server.json_str(om, "key", ""), "home")
          match om.get("query") {
            Some(Object(qm)) =>
              for _, v in qm {
                match v {
                  String(_) | Number(_) | True | False => ()
                  _ => fail("open.query values must be flat primitives")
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

///|
async test "GET /api/unified-search: auth, RMAs + orders + policies, visibility, pagination, i18n, contract" {
  let suffix = @plugin_kit.random_hex(6)
  let base_dir = "/tmp/returns-search-test-\{suffix}"
  let static_dir = "\{base_dir}/public"
  let uploads_dir = "\{base_dir}/uploads"
  @fs.mkdir(static_dir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(uploads_dir, permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file("\{static_dir}/index.html", b"<!doctype html><html></html>")
  defer (@fs.rmdir(base_dir, recursive=true, allow_missing=true) catch { _ => () })

  let cfg : @returns_server.AppConfig = {
    db_path: "\{base_dir}/returns.db",
    uploads_dir,
    static_dir,
    dootask_server: "http://127.0.0.1:9",
    app_id: "returns",
    app_secret: "",
    admin_user_ids: [1],
    support_user_ids: [2],
    warehouse_user_ids: [],
    finance_user_ids: [],
    qc_user_ids: [],
    skip_seed: false,
    version: "0.1.0-test",
    dev_bypass_auth: false,
  }
  let app = @returns_server.AppState::init(cfg)
  app.set_auth_hook(
    Some(fn(tok) {
      match tok {
        "staff-tok" => Some(make_admin_user())
        "guest-member-tok" =>
          Some({
            userid: 88,
            nickname: "普通成员",
            email: "m88@example.com",
            avatar: "",
            is_admin: false,
            is_support: false,
            is_warehouse: false,
            is_finance: false,
            is_qc: false,
            token: tok,
          })
        _ => None
      }
    }),
  )

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  let base_url = "http://127.0.0.1:\{srv.addr.port()}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))
    defer {
      srv.close()
      app.close()
    }

    // 1. Unauthenticated -> 401
    let (unauth_res, _) = @http.get("\{base_url}/api/unified-search?term=ORD")
    assert_eq(unauth_res.code, 401)

    let staff_h : Map[@http.CaseInsensitiveString, String] = Map([])
    staff_h[@http.CaseInsensitiveString("Authorization")] = "Bearer staff-tok"

    // 2. Empty term -> empty entries, isPaginated=false, cursor=null
    let (e_res, e_body) = @http.get(
      "\{base_url}/api/unified-search?term=",
      headers=staff_h,
    )
    assert_eq(e_res.code, 200)
    let e_obj = match (@json.parse(e_body.text()) catch { _ => abort("json") }) {
      Object(m) => m
      _ => abort("obj")
    }
    match e_obj.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => fail("expected empty entries")
    }
    assert_eq(e_obj.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(e_obj.get("cursor"), Some(Json::null()))

    // 3. Staff searches "ORD-202612-1000" -> hits both RMA and Order!
    let (hit_res, hit_body) = @http.get(
      "\{base_url}/api/unified-search?term=ORD-202612-1000&limit=10",
      headers=staff_h,
    )
    assert_eq(hit_res.code, 200)
    let hit_txt = hit_body.text()
    let hit_obj = match (@json.parse(hit_txt) catch { _ => abort("json") }) {
      Object(m) => m
      _ => abort("obj")
    }
    let hit_entries = match hit_obj.get("entries") {
      Some(Array(arr)) => arr
      _ => fail("expected entries")
    }
    assert_true(hit_entries.length() >= 2)
    let mut saw_rma = false
    let mut saw_order = false
    for e in hit_entries {
      assert_valid_returns_search_entry(e)
      if e is Object(m) {
        let id = @returns_server.json_str(m, "id", "")
        if id.has_prefix("rma:") {
          saw_rma = true
        }
        if id.has_prefix("order:") {
          saw_order = true
        }
      }
    }
    assert_true(saw_rma)
    assert_true(saw_order)

    // 4. Non-staff member searches "ORD-202612-1000" -> 0 hits (neither others' RMAs nor Orders leaked!)
    let mem_h : Map[@http.CaseInsensitiveString, String] = Map([])
    mem_h[@http.CaseInsensitiveString("Authorization")] = "Bearer guest-member-tok"
    let (m_res, m_body) = @http.get(
      "\{base_url}/api/unified-search?q=ORD-202612-1000&limit=10",
      headers=mem_h,
    )
    assert_eq(m_res.code, 200)
    let m_obj = match (@json.parse(m_body.text()) catch { _ => abort("json") }) {
      Object(m) => m
      _ => abort("obj")
    }
    match m_obj.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => fail("non-staff must not see others' RMAs or Orders")
    }

    // 5. Pagination + English Accept-Language over broad term "2026"
    let en_h : Map[@http.CaseInsensitiveString, String] = Map([])
    en_h[@http.CaseInsensitiveString("Authorization")] = "Bearer staff-tok"
    en_h[@http.CaseInsensitiveString("Accept-Language")] = "en-US"
    let (p1_res, p1_body) = @http.get(
      "\{base_url}/api/unified-search?term=2026&limit=2&cursor=0",
      headers=en_h,
    )
    assert_eq(p1_res.code, 200)
    let p1_txt = p1_body.text()
    let p1_obj = match (@json.parse(p1_txt) catch { _ => abort("json") }) {
      Object(m) => m
      _ => abort("obj")
    }
    match p1_obj.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 2)
      _ => fail("expected 2 entries on page 1")
    }
    assert_eq(p1_obj.get("isPaginated"), Some(Json::boolean(true)))
    assert_eq(@returns_server.json_str(p1_obj, "cursor", ""), "2")
    assert_true(
      p1_txt.contains("Return & Refund") ||
      p1_txt.contains("Exchange") ||
      p1_txt.contains("Order"),
    )

    let (p2_res, p2_body) = @http.get(
      "\{base_url}/api/unified-search?term=2026&limit=2&cursor=2",
      headers=en_h,
    )
    assert_eq(p2_res.code, 200)
    let p2_obj = match (@json.parse(p2_body.text()) catch { _ => abort("json") }) {
      Object(m) => m
      _ => abort("obj")
    }
    match p2_obj.get("entries") {
      Some(Array(arr)) => assert_true(arr.length() >= 1)
      _ => fail("expected page 2 entries")
    }
  })
}
