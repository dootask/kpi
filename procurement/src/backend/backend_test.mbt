///|
test "domain: tax totals and supplier rating calculations" {
  let (sub, tax, total) = @procurement_server.compute_tax_totals(10000.0, 13.0)
  assert_eq(sub, 10000.0)
  assert_eq(tax, 1300.0)
  assert_eq(total, 11300.0)

  let (score_s, stars_s, tier_s) = @procurement_server.compute_supplier_rating(98.0, 97.0, 4.9)
  assert_eq(tier_s, "S")
  assert_true(score_s >= 92.0)
  assert_true(stars_s >= 4.5)

  let (score_b, _, tier_b) = @procurement_server.compute_supplier_rating(78.0, 80.0, 3.8)
  assert_eq(tier_b, "B")
  assert_true(score_b >= 70.0 && score_b < 82.0)

  let delta = @procurement_server.compute_price_delta_percent(10850.0, Some(11200.0))
  assert_eq(delta, Some(-3.1))
}

///|
test "domain: quote comparison matrix lowest flags and historical price delta" {
  let store = @procurement_server.Store::open(":memory:", skip_seed=false)
  defer store.close()

  let (pr, items, quotes, matrix) = store.get_pr_detail_payload("pr_seed_1")
  assert_eq(pr.pr_no, "PR-202612-001")
  assert_eq(items.length(), 2)
  assert_eq(quotes.length(), 3)
  assert_eq(matrix.rows.length(), 2)
  // Quote 1 has lowest total (6*10850 + 10*2380 = 88900 subtotal * 1.13 = 100457)
  assert_eq(matrix.lowest_total_quote_id, "qt_seed_1")

  // Row 0: Laptop — historical 11200, lowest 10850 on qt_seed_1
  let row0 = matrix.rows[0]
  assert_eq(row0.historical_price, Some(11200.0))
  assert_eq(row0.lowest_unit_price, Some(10850.0))
  let mut q1_laptop_lowest = false
  let mut q1_laptop_delta : Double? = None
  for cell in row0.cells {
    if cell.quote_id == "qt_seed_1" {
      q1_laptop_lowest = cell.is_lowest
      q1_laptop_delta = cell.history_delta_percent
    }
  }
  assert_true(q1_laptop_lowest)
  assert_eq(q1_laptop_delta, Some(-3.1))

  // Row 1: Monitor — historical 2450, lowest 2290 on qt_seed_2
  let row1 = matrix.rows[1]
  assert_eq(row1.historical_price, Some(2450.0))
  assert_eq(row1.lowest_unit_price, Some(2290.0))
  let mut q2_monitor_lowest = false
  for cell in row1.cells {
    if cell.quote_id == "qt_seed_2" {
      q2_monitor_lowest = cell.is_lowest
    }
  }
  assert_true(q2_monitor_lowest)
}

///|
test "store: end-to-end PR -> Quote -> PO -> GRN/QC -> Task -> AP payment" {
  let store = @procurement_server.Store::open(":memory:", skip_seed=false)
  defer store.close()

  let user : @procurement_server.AuthUser = {
    userid: 10,
    nickname: "采购测试员",
    email: "buyer@example.com",
    avatar: "",
    is_admin: true,
    is_buyer: true,
    token: "test_tok",
  }

  // Verify seed counts
  assert_eq(store.list_suppliers().length(), 4)
  assert_eq(store.list_purchase_requests().length(), 4)
  assert_eq(store.list_purchase_orders().length(), 3)
  assert_eq(store.list_payables().length(), 3)

  // Verify seeded QC anomaly receipt exists on PO-1
  let rcs = store.list_receipts_for_po("po_seed_1")
  assert_eq(rcs.length(), 1)
  assert_eq(rcs[0].qc_status, "partial_issue")
  assert_eq(rcs[0].task_converted, false)

  // Mark seeded QC anomaly receipt as converted to project task
  let marked = store.mark_receipt_task_converted(
    "rc_seed_1",
    "跟进 PO-202612-001 交换机质检异常换新",
    10,
  )
  assert_eq(marked.task_converted, true)
  assert_eq(marked.task_title, "跟进 PO-202612-001 交换机质检异常换新")

  // Convert PR-1 (with winning quote qt_seed_1) to PO
  let po = store.convert_pr_to_po("pr_seed_1", Map([]), user)
  assert_eq(po.supplier_id, "sup_seed_1")
  assert_eq(po.status, "ordered")
  assert_true(po.total_amount > 100000.0)

  // Linked AP record should be auto-created
  let linked_ap = store.get_payable_by_po(po.id)
  assert_true(linked_ap is Some(_))
  let ap = linked_ap.unwrap()
  assert_eq(ap.unpaid_amount, po.total_amount)

  // Register partial payment on AP
  let pay_body : Map[String, Json] = Map([])
  pay_body["amount"] = Json::number(30000.0)
  pay_body["method"] = Json::string("bank_transfer")
  pay_body["voucherNo"] = Json::string("VCH-001")
  let (ap_after, payment) = store.record_ap_payment(ap.id, pay_body, user)
  assert_eq(payment.amount, 30000.0)
  assert_eq(ap_after.paid_amount, 30000.0)
  assert_eq(ap_after.status, "partial")

  // Register partial GRN/QC with defects on newly created PO
  let po_items = store.list_po_items(po.id)
  assert_eq(po_items.length(), 2)
  let grn_item : Map[String, Json] = Map([])
  grn_item["poItemId"] = Json::string(po_items[0].id)
  grn_item["receivedQty"] = Json::number(6.0)
  grn_item["qualifiedQty"] = Json::number(5.0)
  grn_item["defectQty"] = Json::number(1.0)
  grn_item["defectNote"] = Json::string("屏幕存在亮点")
  let grn_body : Map[String, Json] = Map([])
  grn_body["items"] = Json::array([Json::object(grn_item)])
  grn_body["defectReason"] = Json::string("1台屏幕亮点")
  let rc = store.create_goods_receipt(po.id, grn_body, user)
  assert_eq(rc.qc_status, "partial_issue")

  let po_after = store.get_purchase_order(po.id).unwrap()
  assert_eq(po_after.status, "partial_received")
  assert_eq(po_after.total_received_qty, 6.0)
  assert_eq(po_after.total_defect_qty, 1.0)
}

///|
test "store: skip_seed starts completely empty" {
  let store = @procurement_server.Store::open(":memory:", skip_seed=true)
  defer store.close()
  assert_eq(store.list_suppliers().length(), 0)
  assert_eq(store.list_purchase_requests().length(), 0)
  assert_eq(store.list_purchase_orders().length(), 0)
  assert_eq(store.list_payables().length(), 0)
  assert_eq(store.list_catalog_items().length(), 0)
  assert_eq(store.list_rma_records().length(), 0)
  assert_eq(store.list_purchase_invoices().length(), 0)
}

///|
test "store: catalog CRUD, SKU uniqueness, filter & status toggle" {
  let store = @procurement_server.Store::open(":memory:", skip_seed=false)
  defer store.close()

  // Seeded catalog items should exist
  let initial = store.list_catalog_items()
  assert_true(initial.length() >= 8)

  // Create new catalog item
  let body : Map[String, Json] = Map([])
  body["sku"] = Json::string("MAT-TEST-001")
  body["itemName"] = Json::string("27寸 4K IPS 专业显示器")
  body["spec"] = Json::string("3840x2160 / USB-C")
  body["unit"] = Json::string("台")
  body["category"] = Json::string("it_hardware")
  body["agreementPrice"] = Json::number(2300.0)
  body["preferredSupplierId"] = Json::string("sup_seed_2")
  let created = store.create_catalog_item(body, 1)
  assert_eq(created.sku, "MAT-TEST-001")
  assert_eq(created.agreement_price, 2300.0)
  assert_eq(created.preferred_supplier_name, "德邦办公供应链有限公司")
  // Enriched from item_price_history (seeded at 2450.0)
  assert_eq(created.last_price, 2450.0)

  // Duplicate SKU must fail
  let mut dup_failed = false
  try {
    let _ = store.create_catalog_item(body, 1)
  } catch {
    _ => dup_failed = true
  }
  assert_true(dup_failed)

  // Update agreement price & disable
  let upd : Map[String, Json] = Map([])
  upd["agreementPrice"] = Json::number(2250.0)
  upd["status"] = Json::string("inactive")
  let updated = store.update_catalog_item(created.id, upd)
  assert_eq(updated.agreement_price, 2250.0)
  assert_eq(updated.status, "inactive")

  // Filter by status=inactive
  let inactive_list = store.list_catalog_items(status="inactive")
  assert_eq(inactive_list.length(), 1)
  assert_eq(inactive_list[0].id, created.id)

  // Delete catalog item
  store.delete_catalog_item(created.id)
  assert_true(store.get_catalog_item(created.id) is None)
}

///|
test "store: tiered multi-level approval workflow (1-step, 2-step, 3-step & rejection)" {
  let store = @procurement_server.Store::open(":memory:", skip_seed=false)
  defer store.close()

  let user : @procurement_server.AuthUser = {
    userid: 20,
    nickname: "审批测试员",
    email: "approver@example.com",
    avatar: "",
    is_admin: true,
    is_buyer: true,
    token: "tok",
  }

  let tiers = store.list_approval_tiers()
  assert_eq(tiers.length(), 3)

  // Helper to build PR payload
  let make_pr_body = fn(title : String, unit_price : Double) -> Map[String, Json] {
    let item : Map[String, Json] = Map([])
    item["itemName"] = Json::string("测试物料")
    item["spec"] = Json::string("标准版")
    item["unit"] = Json::string("套")
    item["quantity"] = Json::number(1.0)
    item["estimatedUnitPrice"] = Json::number(unit_price)
    let b : Map[String, Json] = Map([])
    b["title"] = Json::string(title)
    b["department"] = Json::string("研发中心")
    b["submitNow"] = Json::boolean(true)
    b["items"] = Json::array([Json::object(item)])
    b
  }

  // 1) Small PR (<= 10,000) -> 1 step
  let pr_small = store.create_purchase_request(make_pr_body("小额耗材", 5000.0), user)
  assert_eq(pr_small.status, "pending_approval")
  assert_eq(pr_small.total_steps, 1)
  assert_eq(pr_small.current_step_no, 1)
  let after_s1 = store.transition_purchase_request(
    pr_small.id, "approve", "小额同意", actor_id=20, actor_name="部门经理",
  )
  assert_eq(after_s1.status, "comparing")

  // 2) Medium PR (10,000 - 50,000) -> 2 steps
  let pr_med = store.create_purchase_request(make_pr_body("中额设备", 25000.0), user)
  assert_eq(pr_med.total_steps, 2)
  assert_eq(pr_med.current_step_no, 1)
  // Step 1 approve -> still pending_approval at step 2
  let med_step1 = store.transition_purchase_request(
    pr_med.id, "approve", "部门同意", actor_id=20, actor_name="部门经理",
  )
  assert_eq(med_step1.status, "pending_approval")
  assert_eq(med_step1.current_step_no, 2)
  // Step 2 approve -> enters comparing
  let med_step2 = store.transition_purchase_request(
    pr_med.id, "approve", "财务复核通过", actor_id=21, actor_name="财务主管",
  )
  assert_eq(med_step2.status, "comparing")
  let med_steps = store.list_pr_approval_steps(pr_med.id)
  assert_eq(med_steps.length(), 2)
  assert_eq(med_steps[0].status, "approved")
  assert_eq(med_steps[1].status, "approved")
  assert_eq(med_steps[1].comment, "财务复核通过")

  // 3) Large PR (> 50,000) -> 3 steps, reject at step 2
  let pr_big = store.create_purchase_request(make_pr_body("大额服务器", 88000.0), user)
  assert_eq(pr_big.total_steps, 3)
  let _ = store.transition_purchase_request(
    pr_big.id, "approve", "部门OK", actor_id=20, actor_name="部门经理",
  )
  let rejected = store.transition_purchase_request(
    pr_big.id, "reject", "超出季度预算", actor_id=21, actor_name="财务主管",
  )
  assert_eq(rejected.status, "rejected")
  let big_steps = store.list_pr_approval_steps(pr_big.id)
  assert_eq(big_steps[0].status, "approved")
  assert_eq(big_steps[1].status, "rejected")
  assert_eq(big_steps[2].status, "waiting")
}

///|
test "store: RMA confirm auto-deducts AP idempotently and penalizes supplier QC" {
  let store = @procurement_server.Store::open(":memory:", skip_seed=false)
  defer store.close()

  let user : @procurement_server.AuthUser = {
    userid: 15,
    nickname: "质检主管",
    email: "qc@example.com",
    avatar: "",
    is_admin: true,
    is_buyer: true,
    token: "tok",
  }

  // Check seeded RMA on PO-1 already deducted AP-1 cleanly (42488 - 3500 = 38988, paid 20000 -> unpaid 18988)
  let ap1 = store.get_payable_by_po("po_seed_1").unwrap()
  assert_eq(ap1.original_amount, 42488.0)
  assert_eq(ap1.rma_deduction_amount, 3500.0)
  assert_eq(ap1.total_amount, 38988.0)
  assert_eq(ap1.unpaid_amount, 18988.0)
  let adj1 = store.list_ap_adjustments(ap1.id)
  assert_eq(adj1.length(), 1)

  // Create a new open return_refund RMA on PO-2 (original 29154, paid 15000, unpaid 14154)
  let sup2_before = store.get_supplier("sup_seed_2").unwrap()
  let rma_body : Map[String, Json] = Map([])
  rma_body["rmaType"] = Json::string("return_refund")
  rma_body["itemName"] = Json::string("75寸 4K 会议智能交互大屏")
  rma_body["unit"] = Json::string("台")
  rma_body["quantity"] = Json::number(1.0)
  rma_body["deductionAmount"] = Json::number(4000.0)
  rma_body["reason"] = Json::string("1台触控边框轻微划痕，协商退差价")
  let created_rma = store.create_rma_record("po_seed_2", rma_body, user)
  assert_eq(created_rma.status, "open")
  assert_eq(created_rma.ap_deducted, false)

  // AP-2 must not be deducted while RMA is open
  let ap2_open = store.get_payable_by_po("po_seed_2").unwrap()
  assert_eq(ap2_open.rma_deduction_amount, 0.0)
  assert_eq(ap2_open.total_amount, 29154.0)

  // Confirm RMA -> AP-2 deducted once (29154 - 4000 = 25154, unpaid = 10154)
  let confirmed = store.transition_rma_record(created_rma.id, "confirm", user)
  assert_eq(confirmed.status, "confirmed")
  assert_eq(confirmed.ap_deducted, true)
  let ap2_after = store.get_payable_by_po("po_seed_2").unwrap()
  assert_eq(ap2_after.original_amount, 29154.0)
  assert_eq(ap2_after.rma_deduction_amount, 4000.0)
  assert_eq(ap2_after.total_amount, 25154.0)
  assert_eq(ap2_after.unpaid_amount, 10154.0)

  // Re-confirm & transition to completed -> MUST NOT deduct again (idempotency)
  let _ = store.transition_rma_record(created_rma.id, "confirm", user)
  let completed = store.transition_rma_record(created_rma.id, "complete", user)
  assert_eq(completed.status, "completed")
  let ap2_final = store.get_payable_by_po("po_seed_2").unwrap()
  assert_eq(ap2_final.rma_deduction_amount, 4000.0)
  assert_eq(ap2_final.total_amount, 25154.0)
  assert_eq(store.list_ap_adjustments(ap2_final.id).length(), 1)

  // Supplier 2 rating should now reflect RMA quality penalty
  let sup2_after = store.get_supplier("sup_seed_2").unwrap()
  assert_eq(sup2_after.rma_count, 1)
  assert_true(sup2_after.rma_quality_penalty > 0.0)
  assert_true(sup2_after.qc_pass_rate < sup2_before.qc_pass_rate)
}

///|
test "store: purchase invoice global uniqueness and three-way matching" {
  let store = @procurement_server.Store::open(":memory:", skip_seed=false)
  defer store.close()

  let user : @procurement_server.AuthUser = {
    userid: 18,
    nickname: "财务核销员",
    email: "fin@example.com",
    avatar: "",
    is_admin: true,
    is_buyer: true,
    token: "tok",
  }

  // PO-2 seeded invoice inv_seed_2 matches full amount -> match_status == "matched"
  let twm2 = store.get_po_three_way_match("po_seed_2")
  assert_eq(twm2.ordered_amount, 29154.0)
  assert_eq(twm2.invoiced_amount, 29154.0)
  assert_eq(twm2.pending_invoice_amount, 0.0)
  assert_eq(twm2.match_status, "matched")

  // Duplicate invoice number across another PO must be blocked!
  let dup_body : Map[String, Json] = Map([])
  dup_body["invoiceNo"] = Json::string("31002611004520")
  dup_body["invoiceType"] = Json::string("vat_special")
  dup_body["amountExclTax"] = Json::number(5000.0)
  dup_body["taxRate"] = Json::number(13.0)
  let mut dup_blocked = false
  try {
    let _ = store.create_purchase_invoice("po_seed_3", dup_body, user)
  } catch {
    _ => dup_blocked = true
  }
  assert_true(dup_blocked)

  // Register a valid invoice on PO-3 (total 14012.0 = 12400 excl + 1612 tax)
  let inv_body : Map[String, Json] = Map([])
  inv_body["invoiceNo"] = Json::string("31002612999901")
  inv_body["invoiceCode"] = Json::string("031002600999")
  inv_body["invoiceType"] = Json::string("vat_special")
  inv_body["amountExclTax"] = Json::number(12400.0)
  inv_body["taxRate"] = Json::number(13.0)
  let inv = store.create_purchase_invoice("po_seed_3", inv_body, user)
  assert_eq(inv.invoice_no, "31002612999901")
  assert_eq(inv.total_amount, 14012.0)

  let twm3 = store.get_po_three_way_match("po_seed_3")
  assert_eq(twm3.invoiced_amount, 14012.0)
  assert_eq(twm3.pending_invoice_amount, 0.0)
}

///|
test "store: procurement spend & cost-savings analytics and smooth legacy migration" {
  let store = @procurement_server.Store::open(":memory:", skip_seed=false)
  defer store.close()

  let analytics = store.get_procurement_analytics()
  // PR-1 has 3 quotes: highest (qt_seed_3) vs selected lowest (qt_seed_1) -> positive bid savings!
  assert_true(analytics.total_savings_amount > 0.0)
  assert_true(analytics.savings_rate_percent > 0.0)
  assert_true(analytics.by_department.length() >= 3)
  assert_true(analytics.by_supplier.length() >= 3)
  assert_eq(analytics.total_rma_deduction_amount, 3500.0)
  assert_true(analytics.total_pending_invoice_amount > 0.0)

  // Verify idempotent re-running of V2 migrations on an already-migrated DB does not error or duplicate data
  store.run_v2_migrations()
  assert_eq(store.list_approval_tiers().length(), 3)
  assert_eq(store.list_rma_records().length(), 1)
  assert_eq(store.list_purchase_invoices().length(), 2)
}

///|
async test "store: legacy v0.1.0 SQLite DB migrates seamlessly preserving existing records" {
  let db_path = "/tmp/proc_legacy_mig_test_\{@plugin_kit.now_ms()}.sqlite"
  // 1. Create an old v0.1.0 schema DB lacking V2 columns & tables, with 1 existing AP & PR
  let raw_conn = @sqlite3.Connection::open(db_path)
  let old_sql =
    #|CREATE TABLE suppliers (id TEXT PRIMARY KEY, code TEXT NOT NULL, name TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'office', contact_name TEXT NOT NULL DEFAULT '', contact_phone TEXT NOT NULL DEFAULT '', contact_email TEXT NOT NULL DEFAULT '', payment_terms TEXT NOT NULL DEFAULT '', settlement_days INTEGER NOT NULL DEFAULT 30, bank_name TEXT NOT NULL DEFAULT '', bank_account TEXT NOT NULL DEFAULT '', tax_id TEXT NOT NULL DEFAULT '', tier TEXT NOT NULL DEFAULT 'A', status TEXT NOT NULL DEFAULT 'active', service_score REAL NOT NULL DEFAULT 4.5, base_on_time_rate REAL NOT NULL DEFAULT 95.0, base_qc_pass_rate REAL NOT NULL DEFAULT 98.0, notes TEXT NOT NULL DEFAULT '', created_by INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    #|CREATE TABLE purchase_requests (id TEXT PRIMARY KEY, pr_no TEXT NOT NULL UNIQUE, title TEXT NOT NULL, department TEXT NOT NULL DEFAULT '', requester_id INTEGER NOT NULL DEFAULT 0, requester_name TEXT NOT NULL DEFAULT '', approver_id INTEGER NOT NULL DEFAULT 0, approver_name TEXT NOT NULL DEFAULT '', needed_date TEXT NOT NULL DEFAULT '', urgency TEXT NOT NULL DEFAULT 'normal', status TEXT NOT NULL DEFAULT 'draft', currency TEXT NOT NULL DEFAULT 'CNY', estimated_total REAL NOT NULL DEFAULT 0, reason TEXT NOT NULL DEFAULT '', reject_reason TEXT NOT NULL DEFAULT '', selected_quote_id TEXT NOT NULL DEFAULT '', po_id TEXT NOT NULL DEFAULT '', created_by INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    #|CREATE TABLE accounts_payable (id TEXT PRIMARY KEY, ap_no TEXT NOT NULL UNIQUE, po_id TEXT NOT NULL, po_no TEXT NOT NULL DEFAULT '', supplier_id TEXT NOT NULL DEFAULT '', supplier_name TEXT NOT NULL DEFAULT '', total_amount REAL NOT NULL DEFAULT 0, paid_amount REAL NOT NULL DEFAULT 0, unpaid_amount REAL NOT NULL DEFAULT 0, due_date TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'unpaid', invoice_no TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    #|INSERT INTO suppliers(id, code, name, created_at, updated_at) VALUES ('sup_legacy','SUP-L01','历史老供应商','2026-01-01','2026-01-01');
    #|INSERT INTO purchase_requests(id, pr_no, title, estimated_total, status, created_at, updated_at) VALUES ('pr_legacy','PR-OLD-001','历史请购单',15000,'draft','2026-01-01','2026-01-01');
    #|INSERT INTO accounts_payable(id, ap_no, po_id, po_no, supplier_id, supplier_name, total_amount, paid_amount, unpaid_amount, due_date, status, created_at, updated_at) VALUES ('ap_legacy','AP-OLD-001','po_legacy','PO-OLD-001','sup_legacy','历史老供应商',12000,2000,10000,'2027-01-01','partial','2026-01-01','2026-01-01');
  let mut rem : StringView = old_sql[:]
  while true {
    match raw_conn.prepare_next(rem) {
      None => break
      Some((st, rest)) => {
        while st.step() {
          ()
        }
        st.finalize()
        rem = rest
      }
    }
  }
  raw_conn.close()

  // 2. Open with V2 Store::open -> must run ALTER TABLE, preserve legacy rows, and backfill V2 tables!
  let migrated = @procurement_server.Store::open(db_path, skip_seed=false)

  let prs = migrated.list_purchase_requests()
  assert_eq(prs.length(), 1)
  assert_eq(prs[0].pr_no, "PR-OLD-001")

  let aps = migrated.list_payables()
  assert_eq(aps.length(), 1)
  assert_eq(aps[0].original_amount, 12000.0)
  assert_eq(aps[0].unpaid_amount, 10000.0)

  // V2 tables should be auto-seeded even though legacy tables already had data!
  assert_true(migrated.list_catalog_items().length() >= 8)
  assert_eq(migrated.list_approval_tiers().length(), 3)

  migrated.close()
  @fs.remove(db_path) catch { _ => () }
  @fs.remove("\{db_path}-wal") catch { _ => () }
  @fs.remove("\{db_path}-shm") catch { _ => () }
}

///|
fn search_test_headers(
  token : String,
  lang~ : String = "zh-CN",
) -> Map[@http.CaseInsensitiveString, String] {
  let h : Map[@http.CaseInsensitiveString, String] = Map([])
  h[@http.CaseInsensitiveString("Authorization")] = "Bearer \{token}"
  h[@http.CaseInsensitiveString("Accept-Language")] = lang
  h
}

///|
fn parse_json_obj(raw : String) -> Map[String, Json] {
  let j = @json.parse(raw) catch {
    e => abort("Invalid JSON: \{e}\nraw=\{raw}")
  }
  match j {
    Object(m) => m
    _ => abort("Expected JSON object, got: \{raw}")
  }
}

///|
fn assert_valid_search_entry(entry : Map[String, Json]) -> Unit raise {
  match entry.get("id") {
    Some(String(s)) => assert_true(s != "")
    _ => abort("entry.id must be non-empty string")
  }
  match entry.get("title") {
    Some(String(s)) => assert_true(s != "")
    _ => abort("entry.title must be non-empty string")
  }
  assert_true(entry.get("desc") is Some(String(_)))
  assert_true(entry.get("activity") is Some(String(_)))
  assert_true(entry.get("icon") is Some(String(_)))
  match entry.get("tags") {
    Some(Array(tags)) => {
      assert_true(tags.length() <= 3)
      for t in tags {
        match t {
          Object(tm) => {
            match tm.get("name") {
              Some(String(n)) => assert_true(n != "")
              _ => abort("tag.name must be non-empty string")
            }
            match tm.get("tone") {
              Some(String(tone)) =>
                assert_true(
                  tone == "success" ||
                  tone == "danger" ||
                  tone == "warning" ||
                  tone == "info" ||
                  tone == "muted",
                )
              _ => abort("tag.tone must be valid tone string")
            }
          }
          _ => abort("tag must be JSON object")
        }
      }
    }
    _ => abort("entry.tags must be JSON array")
  }
  match entry.get("open") {
    Some(Object(open_obj)) => {
      assert_eq(open_obj.get("key"), Some(Json::string("home")))
      match open_obj.get("query") {
        Some(Object(q)) =>
          for _, v in q {
            match v {
              String(_) | Number(_) | True | False => ()
              _ => abort("open.query values must be flat primitives")
            }
          }
        _ => abort("open.query must be JSON object")
      }
    }
    _ => abort("entry.open must be JSON object")
  }
}

///|
async test "http: unified-search 401, empty term, cursor pagination, i18n tags & role visibility isolation" {
  let tmp = @fs.tmpdir(prefix="proc_search_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })
  let sdir = "\{tmp}/public"
  let udir = "\{tmp}/uploads"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(udir, permission=0o755, recursive=true, allow_exist=true)

  let admin_user : @procurement_server.AuthUser = {
    userid: 1,
    nickname: "管理员",
    email: "admin@example.com",
    avatar: "",
    is_admin: true,
    is_buyer: true,
    token: "admin-token",
  }
  let buyer_user : @procurement_server.AuthUser = {
    userid: 104,
    nickname: "采购专员",
    email: "buyer@example.com",
    avatar: "",
    is_admin: false,
    is_buyer: true,
    token: "buyer-token",
  }
  let requester_a : @procurement_server.AuthUser = {
    userid: 101,
    nickname: "申请人甲",
    email: "reqa@example.com",
    avatar: "",
    is_admin: false,
    is_buyer: false,
    token: "reqa-token",
  }
  let approver_c : @procurement_server.AuthUser = {
    userid: 102,
    nickname: "审批人丙",
    email: "appc@example.com",
    avatar: "",
    is_admin: false,
    is_buyer: false,
    token: "appc-token",
  }
  let outsider_b : @procurement_server.AuthUser = {
    userid: 103,
    nickname: "无关员工乙",
    email: "other@example.com",
    avatar: "",
    is_admin: false,
    is_buyer: false,
    token: "other-token",
  }

  let config : @procurement_server.AppConfig = {
    db_path: "\{tmp}/proc.sqlite",
    uploads_dir: udir,
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "procurement",
    app_secret: "",
    admin_user_ids: [1],
    buyer_user_ids: [104],
    skip_seed: false,
    version: "0.1.0",
    dev_bypass_auth: false,
  }
  let app = @procurement_server.AppState::init(config)
  defer app.close()
  app.set_auth_hook(
    Some(tok => {
      if tok == "admin-token" {
        Some(admin_user)
      } else if tok == "buyer-token" {
        Some(buyer_user)
      } else if tok == "reqa-token" {
        Some(requester_a)
      } else if tok == "appc-token" {
        Some(approver_c)
      } else if tok == "other-token" {
        Some(outsider_b)
      } else {
        None
      }
    }),
  )

  // Create a PR owned by requester_a with approver_c, then convert it to PO via admin
  let pr_item : Map[String, Json] = Map([])
  pr_item["itemName"] = Json::string("AlphaOnlyToken 专用激光测距仪")
  pr_item["spec"] = Json::string("高精度型")
  pr_item["unit"] = Json::string("台")
  pr_item["quantity"] = Json::number(2.0)
  pr_item["estimatedUnitPrice"] = Json::number(3000.0)
  let pr_body : Map[String, Json] = Map([])
  pr_body["title"] = Json::string("AlphaOnlyToken 实验室测距采购")
  pr_body["department"] = Json::string("质检实验部")
  pr_body["approverId"] = Json::number(102.0)
  pr_body["approverName"] = Json::string("审批人丙")
  pr_body["submitNow"] = Json::boolean(true)
  pr_body["items"] = Json::array([Json::object(pr_item)])
  let pr_a = app.store.create_purchase_request(pr_body, requester_a)
  let _ = app.store.transition_purchase_request(
    pr_a.id,
    "approve",
    "同意采购",
    actor_id=102,
    actor_name="审批人丙",
  )
  let po_body : Map[String, Json] = Map([])
  po_body["supplierId"] = Json::string("sup_seed_1")
  po_body["notes"] = Json::string("AlphaOnlyToken 关联订单")
  let po_a = app.store.convert_pr_to_po(pr_a.id, po_body, admin_user)

  let addr = @socket.Addr::parse("127.0.0.1:0")
  let srv = @http.Server(addr, reuse_addr=true)
  defer srv.close()
  let base_url = "http://127.0.0.1:\{srv.addr.port()}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))

    // 1. Unauthenticated -> 401
    let (r401, _) = @http.get("\{base_url}/api/unified-search?term=PR")
    assert_eq(r401.code, 401)

    // 2. Empty term -> empty entries, isPaginated=false, cursor=null
    let (r_empty, b_empty) = @http.get(
      "\{base_url}/api/unified-search?term=%20%20",
      headers=search_test_headers("admin-token"),
    )
    assert_eq(r_empty.code, 200)
    let j_empty = parse_json_obj(b_empty.text())
    assert_eq(j_empty.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(j_empty.get("cursor"), Some(Json::null()))
    match j_empty.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("empty term must return entries array")
    }

    // 3. Admin search with fallback `q`, case-insensitive match, pagination & strict schema checks
    let (r_p1, b_p1) = @http.get(
      "\{base_url}/api/unified-search?q=2026&limit=2",
      headers=search_test_headers("admin-token", lang="zh-CN"),
    )
    assert_eq(r_p1.code, 200)
    let j_p1 = parse_json_obj(b_p1.text())
    assert_eq(j_p1.get("isPaginated"), Some(Json::boolean(true)))
    assert_eq(j_p1.get("cursor"), Some(Json::string("2")))
    let page1_ids : Array[String] = []
    match j_p1.get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 2)
        for item in arr {
          match item {
            Object(m) => {
              assert_valid_search_entry(m)
              match m.get("id") {
                Some(String(id)) => page1_ids.push(id)
                _ => ()
              }
            }
            _ => abort("entry must be object")
          }
        }
      }
      _ => abort("missing page 1 entries")
    }

    let (r_p2, b_p2) = @http.get(
      "\{base_url}/api/unified-search?term=2026&limit=2&cursor=2",
      headers=search_test_headers("admin-token", lang="zh-CN"),
    )
    assert_eq(r_p2.code, 200)
    let j_p2 = parse_json_obj(b_p2.text())
    match j_p2.get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 2)
        for item in arr {
          match item {
            Object(m) => {
              assert_valid_search_entry(m)
              match m.get("id") {
                Some(String(id)) => assert_true(!page1_ids.contains(id))
                _ => ()
              }
            }
            _ => abort("entry must be object")
          }
        }
      }
      _ => abort("missing page 2 entries")
    }

    // 4. Case-insensitive item search + English Accept-Language tags
    let (r_en, b_en) = @http.get(
      "\{base_url}/api/unified-search?term=thinkpad&limit=10",
      headers=search_test_headers("admin-token", lang="en-US"),
    )
    assert_eq(r_en.code, 200)
    let j_en = parse_json_obj(b_en.text())
    match j_en.get("entries") {
      Some(Array(arr)) => {
        assert_true(arr.length() >= 1)
        let mut saw_en_pr_tag = false
        for item in arr {
          match item {
            Object(m) => {
              assert_valid_search_entry(m)
              if m.get("id") == Some(Json::string("pr:pr_seed_1")) {
                match m.get("tags") {
                  Some(Array(tags)) =>
                    for t in tags {
                      match t {
                        Object(tm) =>
                          if tm.get("name") ==
                            Some(Json::string("Purchase Request")) {
                            saw_en_pr_tag = true
                          }
                        _ => ()
                      }
                    }
                  _ => ()
                }
              }
            }
            _ => ()
          }
        }
        assert_true(saw_en_pr_tag)
      }
      _ => abort("expected thinkpad hits")
    }

    // 5. Role visibility isolation:
    // 5a. Outsider regular user MUST NOT see requester_a's PR/PO, seeded PR/PO, suppliers, or AP
    let (r_out1, b_out1) = @http.get(
      "\{base_url}/api/unified-search?term=AlphaOnlyToken",
      headers=search_test_headers("other-token"),
    )
    assert_eq(r_out1.code, 200)
    match parse_json_obj(b_out1.text()).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("outsider must not see AlphaOnlyToken")
    }
    let (r_out2, b_out2) = @http.get(
      "\{base_url}/api/unified-search?term=2026",
      headers=search_test_headers("other-token"),
    )
    assert_eq(r_out2.code, 200)
    match parse_json_obj(b_out2.text()).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("outsider must not see seeded 2026 records")
    }
    let (r_out3, b_out3) = @http.get(
      "\{base_url}/api/unified-search?term=SUP-001",
      headers=search_test_headers("other-token"),
    )
    assert_eq(r_out3.code, 200)
    match parse_json_obj(b_out3.text()).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("outsider must not see unrelated suppliers")
    }

    // 5b. Requester A sees own PR and linked PO, but NOT AP or others' PRs
    let (r_reqa, b_reqa) = @http.get(
      "\{base_url}/api/unified-search?term=AlphaOnlyToken",
      headers=search_test_headers("reqa-token"),
    )
    assert_eq(r_reqa.code, 200)
    match parse_json_obj(b_reqa.text()).get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 2)
        let ids : Array[String] = []
        for item in arr {
          match item {
            Object(m) => {
              assert_valid_search_entry(m)
              match m.get("id") {
                Some(String(id)) => ids.push(id)
                _ => ()
              }
            }
            _ => ()
          }
        }
        assert_true(ids.contains("pr:\{pr_a.id}"))
        assert_true(ids.contains("po:\{po_a.id}"))
      }
      _ => abort("requester_a must see own PR and converted PO")
    }
    let (r_reqa_ap, b_reqa_ap) = @http.get(
      "\{base_url}/api/unified-search?term=AP-202612-001",
      headers=search_test_headers("reqa-token"),
    )
    assert_eq(r_reqa_ap.code, 200)
    match parse_json_obj(b_reqa_ap.text()).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("regular requester must not see AP records")
    }

    // 5c. Approver C sees PR/PO they approved, but NOT unrelated PR-2
    let (r_appc, b_appc) = @http.get(
      "\{base_url}/api/unified-search?term=AlphaOnlyToken",
      headers=search_test_headers("appc-token"),
    )
    assert_eq(r_appc.code, 200)
    match parse_json_obj(b_appc.text()).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 2)
      _ => abort("approver_c must see approved PR and linked PO")
    }
    let (r_appc_other, b_appc_other) = @http.get(
      "\{base_url}/api/unified-search?term=PR-202612-002",
      headers=search_test_headers("appc-token"),
    )
    assert_eq(r_appc_other.code, 200)
    match parse_json_obj(b_appc_other.text()).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("approver_c must not see unrelated PR")
    }

    // 5d. Buyer sees suppliers & PR/PO across departments, but NOT AP (admin-only)
    let (r_buyer_sup, b_buyer_sup) = @http.get(
      "\{base_url}/api/unified-search?term=SUP-002",
      headers=search_test_headers("buyer-token"),
    )
    assert_eq(r_buyer_sup.code, 200)
    match parse_json_obj(b_buyer_sup.text()).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 1)
      _ => abort("buyer must see suppliers")
    }
    let (r_buyer_ap, b_buyer_ap) = @http.get(
      "\{base_url}/api/unified-search?term=AP-202612-001",
      headers=search_test_headers("buyer-token"),
    )
    assert_eq(r_buyer_ap.code, 200)
    match parse_json_obj(b_buyer_ap.text()).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("buyer must not see finance AP records")
    }

    // 5e. Admin sees AP records
    let (r_admin_ap, b_admin_ap) = @http.get(
      "\{base_url}/api/unified-search?term=AP-202612-001",
      headers=search_test_headers("admin-token"),
    )
    assert_eq(r_admin_ap.code, 200)
    match parse_json_obj(b_admin_ap.text()).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 1)
      _ => abort("admin must see AP records")
    }
  })
}
