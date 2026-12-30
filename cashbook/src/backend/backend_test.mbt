///|
/// Comprehensive backend tests covering PRD CB-01 through CB-06 and
/// security/conservation invariants for Cashbook.

///|
fn make_actor(
  userid : Int32,
  nickname : String,
  is_supervisor~ : Bool = false,
  is_cashier~ : Bool = false,
  is_reviewer~ : Bool = false,
  is_ai~ : Bool = false,
) -> @cashbook_server.AuthUser {
  {
    userid,
    nickname,
    email: "u\{userid}@shiguang-demo.invalid",
    avatar: "",
    is_admin: is_supervisor,
    is_supervisor,
    is_cashier,
    is_reviewer,
    is_ai,
    token: "tok_\{userid}",
  }
}

///|
test "CB-01: Blind count hides book balance before seal across detail/locations/entries/metrics/export/AI; seal + dual distinct sign closes shift" {
  let store = @cashbook_server.Store::open(":memory:")
  defer store.close()

  let duxiao = make_actor(301, "杜晓", is_cashier=true)
  let menghan = make_actor(302, "孟涵", is_cashier=true)
  let ai_caller = make_actor(999, "AI Assistant", is_ai=true)

  // 1. Before sealing round 1, cashier Du Xiao must NOT see book balance anywhere
  let sh_before = store.get_shift("shift_sz01_a_am", duxiao)
  match sh_before {
    Object(m) => {
      assert_eq(@cashbook_server.json_bool(m, "blind_hidden"), true)
      assert_true(!m.contains("book_balance_minor"))
    }
    _ => assert_true(false)
  }

  // Locations list masks SZ01-A balance for cashier and AI
  let locs_ai = store.list_cash_locations(ai_caller)
  match locs_ai {
    Object(m) =>
      match m.get("items") {
        Some(Array(arr)) => {
          let mut checked = false
          for item in arr {
            match item {
              Object(lm) =>
                if @cashbook_server.json_str(lm, "code") == "SZ01-A" {
                  checked = true
                  assert_eq(@cashbook_server.json_bool(lm, "blind_hidden"), true)
                  assert_true(lm.get("balance_minor") == Some(Json::null()))
                }
              _ => ()
            }
          }
          assert_true(checked)
        }
        _ => assert_true(false)
      }
    _ => assert_true(false)
  }

  // Entries list forbids cashier during blind count to prevent back-calculation
  let mut entries_blocked = false
  try {
    let _ = store.list_cash_entries("shift_sz01_a_am", duxiao)
  } catch {
    _ => entries_blocked = true
  }
  assert_true(entries_blocked)

  // Metrics masks CNY on-hand total while SZ01-A is in blind count
  let metrics_cashier = store.get_cash_metrics(duxiao)
  match metrics_cashier {
    Object(m) =>
      match m.get("by_currency") {
        Some(Array(arr)) =>
          for item in arr {
            match item {
              Object(cm) =>
                if @cashbook_server.json_str(cm, "currency") == "CNY" {
                  assert_true(cm.get("on_hand_minor") == Some(Json::null()))
                }
              _ => ()
            }
          }
        _ => assert_true(false)
      }
    _ => assert_true(false)
  }

  // Export entries for blind shift is also blocked for cashier
  let mut export_blocked = false
  let exp_body : Map[String, Json] = Map([])
  exp_body["kind"] = Json::string("entries")
  exp_body["shift_id"] = Json::string("shift_sz01_a_am")
  try {
    let _ = store.create_export(exp_body, duxiao)
  } catch {
    _ => export_blocked = true
  }
  assert_true(export_blocked)

  // 2. Seal round 1 (100*10 + 50*5 + 20*2 + 10*1 = 130000) -> difference is 0!
  let seal_res = store.seal_cash_count("cnt_sz01_a_r1", Map([]), duxiao)
  match seal_res {
    Object(m) => {
      assert_eq(@cashbook_server.json_int64(m, "expected_minor"), 130000L)
      assert_eq(@cashbook_server.json_int64(m, "actual_minor"), 130000L)
      assert_eq(@cashbook_server.json_int64(m, "difference_minor"), 0L)
    }
    _ => assert_true(false)
  }

  // 3. Attempting to close without dual signatures fails
  let mut close_without_sigs_failed = false
  try {
    let _ = store.close_shift("shift_sz01_a_am", Map([]), duxiao)
  } catch {
    _ => close_without_sigs_failed = true
  }
  assert_true(close_without_sigs_failed)

  // 4. Du Xiao signs handover; Du Xiao attempting to also sign receiver MUST fail
  let ho_body : Map[String, Json] = Map([])
  ho_body["kind"] = Json::string("handover")
  let _ = store.sign_cash_handoff("cnt_sz01_a_r1", ho_body, duxiao)

  let mut same_signer_failed = false
  let rc_body : Map[String, Json] = Map([])
  rc_body["kind"] = Json::string("receiver")
  try {
    let _ = store.sign_cash_handoff("cnt_sz01_a_r1", rc_body, duxiao)
  } catch {
    _ => same_signer_failed = true
  }
  assert_true(same_signer_failed)

  // 5. Meng Han signs receiver -> dual distinct signatures complete -> close shift succeeds!
  let _ = store.sign_cash_handoff("cnt_sz01_a_r1", rc_body, menghan)
  let closed = store.close_shift("shift_sz01_a_am", Map([]), duxiao)
  match closed {
    Object(m) => {
      assert_eq(@cashbook_server.json_str(m, "status"), "closed")
      assert_eq(@cashbook_server.json_int64(m, "closed_minor"), 130000L)
    }
    _ => assert_true(false)
  }
}

///|
test "CB-02: Shortage of 10.00 cannot be covered by editing sealed lines; independent approval adjusts balance to 1290.00" {
  let store = @cashbook_server.Store::open(":memory:")
  defer store.close()

  let duxiao = make_actor(301, "杜晓", is_cashier=true)
  let luqi = make_actor(303, "陆琪", is_supervisor=true)
  let guyan = make_actor(304, "顾妍", is_reviewer=true)

  // Seal round 1 first, then supervisor requests recount -> round 2 created (immutable round 1 preserved)
  let _ = store.seal_cash_count("cnt_sz01_a_r1", Map([]), duxiao)
  let rec_body : Map[String, Json] = Map([])
  rec_body["reason"] = Json::string("抽检复点演示短款")
  let rec = store.request_cash_recount("cnt_sz01_a_r1", rec_body, luqi)
  let r2_id = match rec {
    Object(m) => {
      assert_eq(@cashbook_server.json_int(m, "round_no"), 2)
      @cashbook_server.json_str(m, "new_count_id")
    }
    _ => ""
  }
  assert_true(r2_id != "")

  // Enter 100*10 + 50*5 + 20*2 + 10*0 = 129000 (short by 10.00)
  let l1 : Map[String, Json] = Map([])
  l1["denomination_minor"] = Json::number(10000.0)
  l1["quantity"] = Json::number(10.0)
  let l2 : Map[String, Json] = Map([])
  l2["denomination_minor"] = Json::number(5000.0)
  l2["quantity"] = Json::number(5.0)
  let l3 : Map[String, Json] = Map([])
  l3["denomination_minor"] = Json::number(2000.0)
  l3["quantity"] = Json::number(2.0)
  let lines_body : Map[String, Json] = Map([])
  lines_body["lines"] = Json::array([Json::object(l1), Json::object(l2), Json::object(l3)])
  let _ = store.save_cash_count_draft(r2_id, lines_body, duxiao)

  // Seal round 2 -> actual 129000, diff -1000, difference record created
  let sealed_res = store.seal_cash_count(r2_id, Map([]), duxiao)
  let diff_id = match sealed_res {
    Object(m) => {
      assert_eq(@cashbook_server.json_int64(m, "actual_minor"), 129000L)
      assert_eq(@cashbook_server.json_int64(m, "difference_minor"), -1000L)
      @cashbook_server.json_str(m, "difference_id")
    }
    _ => ""
  }
  assert_true(diff_id != "")

  // Editing sealed count lines to cover up shortage MUST fail!
  let mut edit_sealed_failed = false
  try {
    let _ = store.save_cash_count_draft(r2_id, lines_body, duxiao)
  } catch {
    _ => edit_sealed_failed = true
  }
  assert_true(edit_sealed_failed)

  // Du Xiao submits adjustment request (-1000)
  let adj_req : Map[String, Json] = Map([])
  adj_req["amount_minor"] = Json::number(-1000.0)
  adj_req["reason"] = Json::string("少一张10元纸币，申请盘亏调整")
  let adj = store.request_cash_adjustment(diff_id, adj_req, duxiao)
  let adj_id = match adj {
    Object(m) => @cashbook_server.json_str(m, "id")
    _ => ""
  }
  assert_true(adj_id != "")

  // Du Xiao (even if granted reviewer bit) CANNOT self-approve!
  let duxiao_rev = make_actor(301, "杜晓", is_cashier=true, is_reviewer=true)
  let rev_body : Map[String, Json] = Map([])
  rev_body["decision"] = Json::string("approve")
  rev_body["note"] = Json::string("核实盘亏")
  let mut self_approve_failed = false
  try {
    let _ = store.review_cash_adjustment(adj_id, rev_body, duxiao_rev)
  } catch {
    _ => self_approve_failed = true
  }
  assert_true(self_approve_failed)

  // Independent reviewer Gu Yan approves -> balance becomes 129000!
  let approved = store.review_cash_adjustment(adj_id, rev_body, guyan)
  match approved {
    Object(m) => {
      assert_eq(@cashbook_server.json_str(m, "status"), "approved")
      assert_eq(@cashbook_server.json_int64(m, "balance_minor"), 129000L)
    }
    _ => assert_true(false)
  }
}

///|
test "CB-03 & CB-04: Transfer 500 -> receive 480 (in-transit 20) -> return 20 conserves total; concurrent double-receive only succeeds once" {
  let store = @cashbook_server.Store::open(":memory:")
  defer store.close()

  let duxiao = make_actor(301, "杜晓", is_cashier=true)
  let luqi = make_actor(303, "陆琪", is_supervisor=true)

  // Initial balances: loc_sz01_a = 130000, loc_sz01_safe = 500000
  let create_b : Map[String, Json] = Map([])
  create_b["source_location_id"] = Json::string("loc_sz01_a")
  create_b["dest_location_id"] = Json::string("loc_sz01_safe")
  create_b["sent_minor"] = Json::number(50000.0)
  create_b["bag_seal_no"] = Json::string("BAG-CB03-500")
  let trf = store.create_cash_transfer(create_b, duxiao)
  let tid = match trf {
    Object(m) => @cashbook_server.json_str(m, "id")
    _ => ""
  }
  assert_true(tid != "")

  // Send 500.00 -> source drops to 80000, outstanding = 50000, dest stays 500000
  let sent = store.send_cash_transfer(tid, duxiao)
  let v_after_send = match sent {
    Object(m) => {
      assert_eq(@cashbook_server.json_int64(m, "source_balance_minor"), 80000L)
      assert_eq(@cashbook_server.json_int64(m, "outstanding_minor"), 50000L)
      @cashbook_server.json_int(m, "version")
    }
    _ => 0
  }

  // Verify dest has NOT increased yet
  let (rebuilt_safe, cached_safe, ok_safe) = store.rebuild_location_balance(
    "loc_sz01_safe",
  )
  assert_eq(cached_safe, 500000L)
  let _ = (rebuilt_safe, ok_safe)

  // Receive 480.00 -> dest becomes 548000, outstanding = 2000, status = partially_received
  let recv1 : Map[String, Json] = Map([])
  recv1["amount_minor"] = Json::number(48000.0)
  recv1["expected_version"] = Json::number(v_after_send.to_double())
  recv1["note"] = Json::string("实收480元，差20元留待在途")
  let r1 = store.receive_cash_transfer(tid, recv1, luqi)
  match r1 {
    Object(m) => {
      assert_eq(@cashbook_server.json_int64(m, "received_minor"), 48000L)
      assert_eq(@cashbook_server.json_int64(m, "outstanding_minor"), 2000L)
      assert_eq(@cashbook_server.json_int64(m, "dest_balance_minor"), 548000L)
      assert_eq(@cashbook_server.json_str(m, "status"), "partially_received")
    }
    _ => assert_true(false)
  }

  // Concurrent double-receive using stale version v_after_send MUST fail with conflict!
  let mut concurrent_failed = false
  try {
    let _ = store.receive_cash_transfer(tid, recv1, luqi)
  } catch {
    _ => concurrent_failed = true
  }
  assert_true(concurrent_failed)

  // Return remaining 20.00 to source -> sent=50000 = 48000+2000+0+0, source becomes 82000, total conserved!
  let ret_res = store.return_cash_transfer(tid, Map([]), luqi)
  match ret_res {
    Object(m) => {
      assert_eq(@cashbook_server.json_int64(m, "sent_minor"), 50000L)
      assert_eq(@cashbook_server.json_int64(m, "received_minor"), 48000L)
      assert_eq(@cashbook_server.json_int64(m, "returned_minor"), 2000L)
      assert_eq(@cashbook_server.json_int64(m, "loss_minor"), 0L)
      assert_eq(@cashbook_server.json_int64(m, "outstanding_minor"), 0L)
      assert_eq(@cashbook_server.json_int64(m, "source_balance_minor"), 82000L)
      // Total conserved: 82000 + 548000 = 630000 == initial 130000 + 500000!
      assert_eq(82000L + 548000L, 130000L + 500000L)
    }
    _ => assert_true(false)
  }
}

///|
test "CB-05: Source deduplication, electronic payment rejection, reversal cap > original, and cross-currency rejection" {
  let store = @cashbook_server.Store::open(":memory:")
  defer store.close()

  let duxiao = make_actor(301, "杜晓", is_cashier=true)
  let luqi = make_actor(303, "陆琪", is_supervisor=true)

  // 1. Duplicate POS import + electronic payment row in CSV
  let csv = "kind,amount,currency,payment_method,source_system,source_key,reason,voucher_no\nreceipt,100.00,CNY,cash,pos,POS-DUP-999,零售现钞,V1\nreceipt,100.00,CNY,cash,pos,POS-DUP-999,重复行,V1\nreceipt,88.00,CNY,wechat_pay,pos,POS-WX-001,微信扫码支付,V2\n"
  let imp_b : Map[String, Json] = Map([])
  imp_b["shift_id"] = Json::string("shift_sz01_a_am")
  imp_b["csv"] = Json::string(csv)
  let prev = store.preview_import(imp_b, luqi)
  let run_id = match prev {
    Object(m) => {
      assert_eq(@cashbook_server.json_int(m, "valid_rows"), 1)
      assert_eq(@cashbook_server.json_int(m, "skipped_rows"), 1)
      assert_eq(@cashbook_server.json_int(m, "error_rows"), 1)
      @cashbook_server.json_str(m, "id")
    }
    _ => ""
  }
  let _ = store.commit_import(run_id, luqi)

  // Direct electronic payment post MUST fail
  let epay : Map[String, Json] = Map([])
  epay["shift_id"] = Json::string("shift_sz01_a_am")
  epay["kind"] = Json::string("receipt")
  epay["amount_minor"] = Json::number(5000.0)
  epay["payment_method"] = Json::string("alipay")
  let mut epay_rejected = false
  try {
    let _ = store.post_cash_entry(epay, duxiao)
  } catch {
    _ => epay_rejected = true
  }
  assert_true(epay_rejected)

  // 2. Cumulative reversal exceeding original refund (ent_sz01_02 = -20000) MUST fail!
  let rev1 : Map[String, Json] = Map([])
  rev1["amount_minor"] = Json::number(15000.0)
  rev1["reason"] = Json::string("部分冲正退款150元")
  let _ = store.request_entry_reversal("ent_sz01_02", rev1, duxiao)

  let rev2 : Map[String, Json] = Map([])
  rev2["amount_minor"] = Json::number(10000.0)
  rev2["reason"] = Json::string("再次冲正100元超过原单200元")
  let mut cap_exceeded = false
  try {
    let _ = store.request_entry_reversal("ent_sz01_02", rev2, duxiao)
  } catch {
    _ => cap_exceeded = true
  }
  assert_true(cap_exceeded)

  // 3. Cross-currency transfer CNY -> USD MUST be rejected!
  let xcur : Map[String, Json] = Map([])
  xcur["source_location_id"] = Json::string("loc_sz01_a")
  xcur["dest_location_id"] = Json::string("loc_sz01_usd")
  xcur["sent_minor"] = Json::number(10000.0)
  let mut xcur_rejected = false
  try {
    let _ = store.create_cash_transfer(xcur, luqi)
  } catch {
    _ => xcur_rejected = true
  }
  assert_true(xcur_rejected)
}

///|
test "CB-06: Closed shift cannot be edited; amendment posts to current shift referencing original while preserving closed balance and rebuild consistency" {
  let store = @cashbook_server.Store::open(":memory:")
  defer store.close()

  let duxiao = make_actor(301, "杜晓", is_cashier=true)
  let luqi = make_actor(303, "陆琪", is_supervisor=true)

  // Direct posting into closed shift_sz01_a_prev MUST fail
  let bad_post : Map[String, Json] = Map([])
  bad_post["shift_id"] = Json::string("shift_sz01_a_prev")
  bad_post["kind"] = Json::string("receipt")
  bad_post["amount_minor"] = Json::number(5000.0)
  let mut closed_post_blocked = false
  try {
    let _ = store.post_cash_entry(bad_post, duxiao)
  } catch {
    _ => closed_post_blocked = true
  }
  assert_true(closed_post_blocked)

  // Amend closed shift with late 50.00 cash receipt -> posts into current active shift_sz01_a_am
  let amd_body : Map[String, Json] = Map([])
  amd_body["amount_minor"] = Json::number(5000.0)
  amd_body["reason"] = Json::string("补录前班晚到现金 50.00 元")
  let amd = store.amend_closed_shift("shift_sz01_a_prev", amd_body, duxiao)
  match amd {
    Object(m) => {
      assert_eq(@cashbook_server.json_str(m, "original_shift_id"), "shift_sz01_a_prev")
      assert_eq(@cashbook_server.json_str(m, "current_shift_id"), "shift_sz01_a_am")
      assert_eq(@cashbook_server.json_int64(m, "original_shift_closed_minor"), 100000L)
    }
    _ => assert_true(false)
  }

  // Original closed shift remains strictly 100000!
  let prev_sh = store.get_shift("shift_sz01_a_prev", luqi)
  match prev_sh {
    Object(m) => {
      assert_eq(@cashbook_server.json_int64(m, "closed_minor"), 100000L)
      assert_eq(@cashbook_server.json_int64(m, "book_balance_minor"), 100000L)
    }
    _ => assert_true(false)
  }

  // Rebuild balance from opening + all valid entries matches cached location_balances (130000 + 5000 = 135000)
  let (rebuilt, cached, consistent) = store.rebuild_location_balance("loc_sz01_a")
  assert_eq(rebuilt, 135000L)
  assert_eq(cached, 135000L)
  assert_true(consistent)
}

///|
test "CB-07: Single active shift constraint, opening handoff tamper block, reversal independent approval, and AI write block" {
  let store = @cashbook_server.Store::open(":memory:")
  defer store.close()

  let duxiao = make_actor(301, "杜晓", is_cashier=true)
  let guyan = make_actor(304, "顾妍", is_reviewer=true)
  let ai_actor = make_actor(999, "AI", is_ai=true)

  // 1. Opening a second active shift on loc_sz01_a MUST fail (max 1 active shift per location)
  let dup_shift : Map[String, Json] = Map([])
  dup_shift["location_id"] = Json::string("loc_sz01_a")
  dup_shift["business_date"] = Json::string("2027-02-01")
  dup_shift["confirm_physical_received"] = Json::boolean(true)
  let mut second_shift_blocked = false
  try {
    let _ = store.open_shift(dup_shift, duxiao)
  } catch {
    _ => second_shift_blocked = true
  }
  assert_true(second_shift_blocked)

  // 2. AI actor CANNOT post entries, create transfers, or seal counts
  let ai_entry : Map[String, Json] = Map([])
  ai_entry["shift_id"] = Json::string("shift_sz01_a_am")
  ai_entry["kind"] = Json::string("receipt")
  ai_entry["amount_minor"] = Json::number(1000.0)
  let mut ai_write_blocked = false
  try {
    let _ = store.post_cash_entry(ai_entry, ai_actor)
  } catch {
    _ => ai_write_blocked = true
  }
  assert_true(ai_write_blocked)

  // 3. Reversal request + independent approval atomically posts reversal entry
  let rev_req : Map[String, Json] = Map([])
  rev_req["amount_minor"] = Json::number(20000.0)
  rev_req["reason"] = Json::string("退款单重复录入，申请冲正 200.00 元")
  let req_res = store.request_entry_reversal("ent_sz01_02", rev_req, duxiao)
  let rev_id = match req_res {
    Object(m) => @cashbook_server.json_str(m, "id")
    _ => ""
  }
  assert_true(rev_id != "")

  // Du Xiao cannot self-approve reversal
  let duxiao_rev = make_actor(301, "杜晓", is_cashier=true, is_reviewer=true)
  let appr_body : Map[String, Json] = Map([])
  appr_body["decision"] = Json::string("approve")
  appr_body["note"] = Json::string("独立复核同意冲正")
  let mut self_rev_blocked = false
  try {
    let _ = store.review_entry_reversal(rev_id, appr_body, duxiao_rev)
  } catch {
    _ => self_rev_blocked = true
  }
  assert_true(self_rev_blocked)

  // Gu Yan approves -> reversal entry posted -> balance increases from 130000 to 150000
  let approved = store.review_entry_reversal(rev_id, appr_body, guyan)
  match approved {
    Object(m) => {
      assert_eq(@cashbook_server.json_str(m, "status"), "approved")
      assert_true(@cashbook_server.json_str(m, "reversal_entry_id") != "")
    }
    _ => assert_true(false)
  }
  let (rebuilt, cached, consistent) = store.rebuild_location_balance("loc_sz01_a")
  assert_eq(rebuilt, 150000L)
  assert_eq(cached, 150000L)
  assert_true(consistent)
}
