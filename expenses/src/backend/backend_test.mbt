///|
/// Comprehensive unit & HTTP integration tests for DooTask Expenses & Budgets backend.

///|
async fn with_test_server(
  skip_seed~ : Bool = true,
  f : async (AppState, String) -> Unit,
) -> Unit {
  let suffix = @plugin_kit.random_hex(6)
  let base_dir = "/tmp/dootask-expenses-test-\{suffix}"
  let uploads_dir = "\{base_dir}/uploads"
  let static_dir = "\{base_dir}/public"
  @fs.mkdir(uploads_dir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(
    "\{static_dir}/assets",
    permission=0o755,
    recursive=true,
    allow_exist=true,
  )
  @fs.write_file(
    "\{static_dir}/index.html",
    b"<!doctype html><html><body>EXPENSES_SPA</body></html>",
  )
  @fs.write_file(
    "\{static_dir}/assets/app.js",
    b"console.log('expenses-plain');",
  )
  @fs.write_file(
    "\{static_dir}/assets/app.js.br",
    b"BR_PRECOMPRESSED_BYTES",
  )
  @fs.write_file(
    "\{static_dir}/assets/app.js.gz",
    b"GZ_PRECOMPRESSED_BYTES",
  )

  let config : AppConfig = {
    db_path: "\{base_dir}/expenses.db",
    uploads_dir,
    static_dir,
    dootask_server: "http://127.0.0.1:9",
    app_id: "expenses",
    app_secret: "",
    admin_user_ids: [1],
    finance_user_ids: [2],
    skip_seed,
    version: "0.1.0-test",
    dev_bypass_auth: false,
  }

  let app = AppState::init(config)
  app.set_auth_hook(
    Some(fn(tok) {
      match tok {
        "admin-tok" =>
          Some({
            userid: 1,
            nickname: "管理员",
            email: "admin@test.local",
            avatar: "",
            is_admin: true,
            is_finance: true,
            token: tok,
          })
        "finance-tok" =>
          Some({
            userid: 2,
            nickname: "财务出纳",
            email: "finance@test.local",
            avatar: "",
            is_admin: false,
            is_finance: true,
            token: tok,
          })
        "emp-tok" =>
          Some({
            userid: 10,
            nickname: "张三",
            email: "emp@test.local",
            avatar: "",
            is_admin: false,
            is_finance: false,
            token: tok,
          })
        "mgr-tok" =>
          Some({
            userid: 20,
            nickname: "李经理",
            email: "mgr@test.local",
            avatar: "",
            is_admin: false,
            is_finance: false,
            token: tok,
          })
        "vp-tok" =>
          Some({
            userid: 30,
            nickname: "王总监",
            email: "vp@test.local",
            avatar: "",
            is_admin: false,
            is_finance: false,
            token: tok,
          })
        _ => None
      }
    }),
  )

  let addr = @socket.Addr::parse("127.0.0.1:0")
  let srv = @http.Server(addr, reuse_addr=true)
  let bound = srv.addr
  let base_url = "http://127.0.0.1:\{bound.port()}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))
    defer {
      srv.close()
      app.close()
    }
    f(app, base_url)
  })
}

///|
fn auth_headers(tok : String) -> Map[@http.CaseInsensitiveString, String] {
  let h : Map[@http.CaseInsensitiveString, String] = Map([])
  h["Authorization"] = "Bearer \{tok}"
  h
}

///|
fn parse_json_obj(body : &@io.Data) -> Map[String, Json] raise {
  let txt = body.text()
  match @json.parse(txt) {
    Object(m) => m
    _ => fail("Expected JSON object, got: \{txt}")
  }
}

///|
test "domain: VAT price/tax separation & loan offset net & bank masking" {
  // 13% VAT special invoice: 1130 => excl 1000, tax 130, deductible 130
  let t1 = compute_tax_breakdown(1130.0, "vat_special", 13.0)
  assert_eq(t1.amount_excl_tax, 1000.0)
  assert_eq(t1.tax_amount, 130.0)
  assert_eq(t1.deductible_tax, 130.0)

  // 6% VAT normal invoice: 1060 => excl 1000, tax 60, deductible 0
  let t2 = compute_tax_breakdown(1060.0, "vat_normal", 6.0)
  assert_eq(t2.amount_excl_tax, 1000.0)
  assert_eq(t2.tax_amount, 60.0)
  assert_eq(t2.deductible_tax, 0.0)

  // No invoice => 0 tax
  let t3 = compute_tax_breakdown(500.0, "none", 6.0)
  assert_eq(t3.amount_excl_tax, 500.0)
  assert_eq(t3.tax_amount, 0.0)
  assert_eq(t3.deductible_tax, 0.0)

  // Loan offset net: company pays employee (+550) vs employee refunds company (-500)
  assert_eq(compute_loan_offset_net(2350.0, 1800.0), 550.0)
  assert_eq(compute_loan_offset_net(1500.0, 2000.0), -500.0)
  assert_eq(compute_loan_offset_net(1000.0, 1000.0), 0.0)

  // Bank card masking
  assert_eq(mask_bank_card("6225882100458842"), "6225 **** **** 8842")
  assert_eq(mask_bank_card("123456"), "**** 3456")

  // Policy daily & per_item over-limit evaluation
  let policies : Array[ExpensePolicy] = [
    {
      id: "p1",
      category: "hotel",
      limit_type: "daily",
      max_amount: 500.0,
      enabled: true,
      note: "",
      updated_by: 1,
      updated_at: 0L,
    },
    {
      id: "p2",
      category: "meal",
      limit_type: "daily",
      max_amount: 100.0,
      enabled: true,
      note: "",
      updated_by: 1,
      updated_at: 0L,
    },
  ]
  let items : Array[ExpenseItemInput] = [
    {
      category: "hotel",
      expense_date: "2026-12-20",
      description: "Hotel",
      amount: 680.0,
      invoice_type: "vat_special",
      tax_rate: 6.0,
      invoice_no: "inv-01",
    },
    {
      category: "meal",
      expense_date: "2026-12-20",
      description: "Lunch",
      amount: 65.0,
      invoice_type: "vat_normal",
      tax_rate: 0.0,
      invoice_no: "",
    },
    {
      category: "meal",
      expense_date: "2026-12-20",
      description: "Dinner",
      amount: 70.0,
      invoice_type: "vat_normal",
      tax_rate: 0.0,
      invoice_no: "",
    },
  ]
  let eval = evaluate_claim_items(items, policies)
  assert_true(eval.has_over_limit)
  // hotel over by 180 + meal daily sum (65+70=135) over 100 by 35 => total over 215
  assert_eq(eval.over_limit_amount, 215.0)
  assert_eq(eval.items[0].is_over_limit, true)
  assert_eq(eval.items[1].is_over_limit, true)
  assert_eq(eval.items[2].is_over_limit, true)
}

///|
async test "integration: auth 401, idempotent seed data, static .br/.gz hosting" {
  with_test_server(skip_seed=false, fn(_app, base_url) {
    // 1. Health check public
    let (hres, hbody) = @http.get("\{base_url}/api/health")
    assert_eq(hres.code, 200)
    let hobj = parse_json_obj(hbody)
    assert_eq(json_bool(hobj, "ok", false), true)

    // 2. Unauthenticated /api/claims -> 401
    let (u_res, _) = @http.get("\{base_url}/api/claims")
    assert_eq(u_res.code, 401)

    // 3. Seeded data check (5 claims, 3 budgets, 4 policies, 1 loan)
    let (c_res, c_body) = @http.get(
      "\{base_url}/api/claims",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(c_res.code, 200)
    let c_obj = parse_json_obj(c_body)
    match c_obj.get("items") {
      Some(Array(arr)) => assert_eq(arr.length(), 5)
      _ => fail("expected 5 seeded claims")
    }

    let (b_res, b_body) = @http.get(
      "\{base_url}/api/budgets",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(b_res.code, 200)
    match parse_json_obj(b_body).get("items") {
      Some(Array(arr)) => assert_eq(arr.length(), 3)
      _ => fail("expected 3 seeded budgets")
    }

    let (p_res, p_body) = @http.get(
      "\{base_url}/api/policies",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(p_res.code, 200)
    match parse_json_obj(p_body).get("items") {
      Some(Array(arr)) => assert_eq(arr.length(), 4)
      _ => fail("expected 4 seeded policies")
    }

    let (l_res, l_body) = @http.get(
      "\{base_url}/api/loans",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(l_res.code, 200)
    match parse_json_obj(l_body).get("items") {
      Some(Array(arr)) => assert_eq(arr.length(), 1)
      _ => fail("expected 1 seeded loan")
    }

    // 4. Static .br & .gz negotiation + Vary: Accept-Encoding + missing asset 404
    let br_h : Map[@http.CaseInsensitiveString, String] = Map([])
    br_h["Accept-Encoding"] = "gzip, deflate, br"
    let (br_res, br_body) = @http.get(
      "\{base_url}/assets/app.js",
      headers=br_h,
    )
    assert_eq(br_res.code, 200)
    assert_eq(br_res.headers.get("content-encoding"), Some("br"))
    assert_eq(br_res.headers.get("vary"), Some("Accept-Encoding"))
    assert_eq(br_body.text(), "BR_PRECOMPRESSED_BYTES")

    let gz_h : Map[@http.CaseInsensitiveString, String] = Map([])
    gz_h["Accept-Encoding"] = "gzip"
    let (gz_res, gz_body) = @http.get(
      "\{base_url}/assets/app.js",
      headers=gz_h,
    )
    assert_eq(gz_res.code, 200)
    assert_eq(gz_res.headers.get("content-encoding"), Some("gzip"))
    assert_eq(gz_body.text(), "GZ_PRECOMPRESSED_BYTES")

    let (miss_res, _) = @http.get("\{base_url}/assets/does-not-exist.js")
    assert_eq(miss_res.code, 404)

    let (spa_res, spa_body) = @http.get("\{base_url}/budgets")
    assert_eq(spa_res.code, 200)
    assert_true(spa_body.text().contains("EXPENSES_SPA"))
  })
}

///|
async test "integration: invoice duplicate 409 lock, policy over-limit, loan offset, multi-step approval, batch payout" {
  with_test_server(skip_seed=true, fn(app, base_url) {
    let notified_users : Array[Int32] = []
    app.set_notify_hook(
      Some(fn(uid, _msg) {
        notified_users.push(uid)
        true
      }),
    )

    // 1. Admin creates policy (hotel <= 500 daily) and budget pool
    let (pol_res, _) = @http.put(
      "\{base_url}/api/policies",
      "{\"category\":\"hotel\",\"limitType\":\"daily\",\"maxAmount\":500,\"enabled\":true,\"note\":\"酒店限额500\"}",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(pol_res.code, 200)

    let (bud_res, bud_body) = @http.post(
      "\{base_url}/api/budgets",
      "{\"name\":\"研发Q4预算\",\"scopeType\":\"department\",\"departmentName\":\"研发部\",\"periodType\":\"quarterly\",\"periodLabel\":\"2026-Q4\",\"totalAmount\":10000,\"warnPercent\":80}",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(bud_res.code, 201)
    let budget_id = match parse_json_obj(bud_body).get("budget") {
      Some(Object(bm)) => json_str(bm, "id", "")
      _ => fail("missing budget")
    }

    // 2. Employee creates Advance Loan ¥2000 -> Manager approves -> Finance disburses
    let (l_res, l_body) = @http.post(
      "\{base_url}/api/loans",
      "{\"title\":\"出差备用金\",\"department\":\"研发部\",\"budgetId\":\"\{budget_id}\",\"amount\":2000,\"purpose\":\"客户实施\",\"expectedRepayDate\":\"2026-12-31\",\"approverId\":20,\"approverName\":\"李经理\",\"bankAccountName\":\"张三\",\"bankName\":\"招商银行\",\"bankAccountNo\":\"6225880011223344\"}",
      headers=auth_headers("emp-tok"),
    )
    assert_eq(l_res.code, 201)
    let loan_id = match parse_json_obj(l_body).get("loan") {
      Some(Object(lm)) => json_str(lm, "id", "")
      _ => fail("missing loan")
    }

    let (la_res, _) = @http.post(
      "\{base_url}/api/loans/\{loan_id}/approve",
      "{}",
      headers=auth_headers("mgr-tok"),
    )
    assert_eq(la_res.code, 200)

    let (ld_res, _) = @http.post(
      "\{base_url}/api/loans/\{loan_id}/disburse",
      "{\"receiptNo\":\"LOAN-REC-001\"}",
      headers=auth_headers("finance-tok"),
    )
    assert_eq(ld_res.code, 200)

    // 3. Employee submits over-limit claim WITHOUT overLimitReason -> 400 OVER_LIMIT_REASON_REQUIRED
    let over_no_reason = "{\"title\":\"超标住宿\",\"budgetId\":\"\{budget_id}\",\"approvers\":[{\"userid\":20,\"nickname\":\"李经理\"},{\"userid\":30,\"nickname\":\"王总监\"}],\"submitNow\":true,\"items\":[{\"category\":\"hotel\",\"expenseDate\":\"2026-12-20\",\"description\":\"酒店\",\"amount\":680,\"invoiceType\":\"vat_special\",\"taxRate\":6,\"invoiceNo\":\"INV-LOCK-001\"}]}"
    let (ol_res, ol_body) = @http.post(
      "\{base_url}/api/claims",
      over_no_reason,
      headers=auth_headers("emp-tok"),
    )
    assert_eq(ol_res.code, 400)
    assert_eq(json_str(parse_json_obj(ol_body), "code", ""), "OVER_LIMIT_REASON_REQUIRED")

    // 4. Employee submits valid over-limit claim WITH reason & loan offset (1500 total - 2000 loan = -500 employee refund!)
    let claim1_json = "{\"title\":\"现场差旅冲借款\",\"budgetId\":\"\{budget_id}\",\"loanId\":\"\{loan_id}\",\"loanOffsetAmount\":2000,\"overLimitReason\":\"展馆周边酒店涨价\",\"bankAccountName\":\"张三\",\"bankName\":\"招商银行\",\"bankAccountNo\":\"6225880011223344\",\"approvers\":[{\"userid\":20,\"nickname\":\"李经理\"},{\"userid\":30,\"nickname\":\"王总监\"}],\"submitNow\":true,\"items\":[{\"category\":\"hotel\",\"expenseDate\":\"2026-12-20\",\"description\":\"酒店\",\"amount\":680,\"invoiceType\":\"vat_special\",\"taxRate\":6,\"invoiceNo\":\"INV-LOCK-001\"},{\"category\":\"travel\",\"expenseDate\":\"2026-12-20\",\"description\":\"机票\",\"amount\":820,\"invoiceType\":\"vat_special\",\"taxRate\":9,\"invoiceNo\":\"INV-LOCK-002\"}]}"
    let (c1_res, c1_body) = @http.post(
      "\{base_url}/api/claims",
      claim1_json,
      headers=auth_headers("emp-tok"),
    )
    assert_eq(c1_res.code, 201)
    let c1_obj = match parse_json_obj(c1_body).get("claim") {
      Some(Object(m)) => m
      _ => fail("missing claim1")
    }
    let claim1_id = json_str(c1_obj, "id", "")
    let claim1_no = json_str(c1_obj, "claimNo", "")
    assert_eq(json_double(c1_obj, "totalAmount", 0.0), 1500.0)
    assert_eq(json_double(c1_obj, "loanOffsetAmount", 0.0), 2000.0)
    assert_eq(json_double(c1_obj, "netPayoutAmount", 0.0), -500.0)
    assert_eq(json_bool(c1_obj, "hasOverLimit", false), true)
    assert_eq(json_double(c1_obj, "overLimitAmount", 0.0), 180.0)

    // 5. Global Invoice Duplicate Lock: another claim using same invoice number (case/space insensitive) -> HTTP 409 INVOICE_DUPLICATE
    let dup_json = "{\"title\":\"重复报销测试\",\"approvers\":[{\"userid\":20,\"nickname\":\"李经理\"}],\"submitNow\":true,\"items\":[{\"category\":\"travel\",\"expenseDate\":\"2026-12-21\",\"description\":\"重复票\",\"amount\":200,\"invoiceType\":\"vat_normal\",\"taxRate\":0,\"invoiceNo\":\" inv-lock-001 \"}]}"
    let (dup_res, dup_body) = @http.post(
      "\{base_url}/api/claims",
      dup_json,
      headers=auth_headers("admin-tok"),
    )
    assert_eq(dup_res.code, 409)
    let dup_obj = parse_json_obj(dup_body)
    assert_eq(json_str(dup_obj, "code", ""), "INVOICE_DUPLICATE")
    assert_true(json_str(dup_obj, "message", "").contains(claim1_no))

    // 6. Multi-step serial approval: mgr (20) approves -> moves to vp (30) -> vp approves -> approved
    let (ap1_res, ap1_body) = @http.post(
      "\{base_url}/api/claims/\{claim1_id}/approve",
      "{\"comment\":\"一级同意\"}",
      headers=auth_headers("mgr-tok"),
    )
    assert_eq(ap1_res.code, 200)
    match parse_json_obj(ap1_body).get("claim") {
      Some(Object(m)) => {
        assert_eq(json_str(m, "status", ""), "pending")
        assert_eq(json_int(m, "currentApproverId", 0), 30)
      }
      _ => fail("missing claim")
    }

    let (ap2_res, ap2_body) = @http.post(
      "\{base_url}/api/claims/\{claim1_id}/approve",
      "{\"comment\":\"终审同意\"}",
      headers=auth_headers("vp-tok"),
    )
    assert_eq(ap2_res.code, 200)
    match parse_json_obj(ap2_body).get("claim") {
      Some(Object(m)) => assert_eq(json_str(m, "status", ""), "approved")
      _ => fail("missing claim")
    }

    // 7. Finance creates payout batch -> claim becomes paid, loan becomes settled, notification sent
    let (pay_res, pay_body) = @http.post(
      "\{base_url}/api/payout-batches",
      "{\"title\":\"测试批次\",\"bankReceiptNo\":\"CMB-TEST-9988\",\"claimIds\":[\"\{claim1_id}\"]}",
      headers=auth_headers("finance-tok"),
    )
    assert_eq(pay_res.code, 201)
    let pay_obj = parse_json_obj(pay_body)
    match pay_obj.get("batch") {
      Some(Object(bm)) => {
        assert_eq(json_int(bm, "claimCount", 0), 1)
        assert_eq(json_str(bm, "bankReceiptNo", ""), "CMB-TEST-9988")
      }
      _ => fail("missing batch")
    }
    assert_true(notified_users.contains(10))

    // Check loan settled
    let (lcheck_res, lcheck_body) = @http.get(
      "\{base_url}/api/loans",
      headers=auth_headers("emp-tok"),
    )
    assert_eq(lcheck_res.code, 200)
    match parse_json_obj(lcheck_body).get("items") {
      Some(Array(arr)) =>
        match arr[0] {
          Object(lm) => assert_eq(json_str(lm, "status", ""), "settled")
          _ => fail("bad loan row")
        }
      _ => fail("missing loans")
    }

    // Check budget spent updated to 1500
    let (bcheck_res, bcheck_body) = @http.get(
      "\{base_url}/api/budgets",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(bcheck_res.code, 200)
    match parse_json_obj(bcheck_body).get("items") {
      Some(Array(arr)) =>
        match arr[0] {
          Object(bm) => {
            assert_eq(json_double(bm, "spentAmount", 0.0), 1500.0)
            assert_eq(json_double(bm, "frozenAmount", 0.0), 0.0)
            assert_eq(json_double(bm, "availableAmount", 0.0), 8500.0)
          }
          _ => fail("bad budget row")
        }
      _ => fail("missing budgets")
    }
  })
}

///|
async test "integration: invoice upload anti-XSS whitelist & 60s one-time short link" {
  with_test_server(skip_seed=true, fn(_app, base_url) {
    let boundary = "----TestBoundExpenses123"

    // 1. Reject SVG XSS upload -> HTTP 400
    let svg_body = "--\{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"evil.svg\"\r\nContent-Type: image/svg+xml\r\n\r\n<svg xmlns=\"http://www.w3.org/2000/svg\" onload=\"alert(1)\"></svg>\r\n--\{boundary}--\r\n"
    let svg_h = auth_headers("emp-tok")
    svg_h["Content-Type"] = "multipart/form-data; boundary=\{boundary}"
    let (svg_res, _) = @http.post(
      "\{base_url}/api/uploads",
      svg_body,
      headers=svg_h,
    )
    assert_eq(svg_res.code, 400)

    // 2. Reject HTML upload -> HTTP 400
    let html_body = "--\{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"invoice.html\"\r\nContent-Type: text/html\r\n\r\n<html><script>alert(1)</script></html>\r\n--\{boundary}--\r\n"
    let html_h = auth_headers("emp-tok")
    html_h["Content-Type"] = "multipart/form-data; boundary=\{boundary}"
    let (html_res, _) = @http.post(
      "\{base_url}/api/uploads",
      html_body,
      headers=html_h,
    )
    assert_eq(html_res.code, 400)

    // 3. Accept valid PDF upload -> HTTP 201 -> generate 60s one-time link -> 1st GET 200, 2nd GET 404
    let pdf_body = "--\{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"e-invoice.pdf\"\r\nContent-Type: application/pdf\r\n\r\n%PDF-1.4\n%fake-invoice-pdf-content\n%%EOF\r\n--\{boundary}--\r\n"
    let pdf_h = auth_headers("emp-tok")
    pdf_h["Content-Type"] = "multipart/form-data; boundary=\{boundary}"
    let (pdf_res, pdf_resp) = @http.post(
      "\{base_url}/api/uploads",
      pdf_body,
      headers=pdf_h,
    )
    assert_eq(pdf_res.code, 201)
    let file_id = match parse_json_obj(pdf_resp).get("file") {
      Some(Object(fm)) => json_str(fm, "id", "")
      _ => fail("missing file object")
    }

    let (link_res, link_body) = @http.post(
      "\{base_url}/api/uploads/\{file_id}/link",
      "{\"inline\":true}",
      headers=auth_headers("emp-tok"),
    )
    assert_eq(link_res.code, 200)
    let link_url = json_str(parse_json_obj(link_body), "url", "")
    assert_true(link_url.has_prefix("/apps/expenses/api/downloads/"))

    let (dl1_res, dl1_body) = @http.get("\{base_url}\{link_url}")
    assert_eq(dl1_res.code, 200)
    assert_true(dl1_body.text().contains("%PDF-1.4"))

    // Second GET must return 404 (one-time token consumed)
    let (dl2_res, _) = @http.get("\{base_url}\{link_url}")
    assert_eq(dl2_res.code, 404)
  })
}

///|
fn assert_valid_search_entry(entry : Json) -> (String, String, Array[String]) raise {
  let obj = match entry {
    Object(m) => m
    _ => fail("search entry must be an object")
  }
  let id = json_str(obj, "id", "")
  assert_true(id.has_prefix("claim:") || id.has_prefix("budget:"))
  let title = json_str(obj, "title", "")
  assert_true(title != "")
  let desc = json_str(obj, "desc", "")
  assert_true(desc != "")
  let activity = json_str(obj, "activity", "")
  assert_true(activity.contains("T") && activity.has_suffix("Z"))
  assert_eq(json_str(obj, "icon", "NON_EMPTY"), "")

  let tag_names : Array[String] = []
  match obj.get("tags") {
    Some(Array(tags)) => {
      assert_true(tags.length() <= 3)
      for t in tags {
        match t {
          Object(tm) => {
            let name = json_str(tm, "name", "")
            let tone = json_str(tm, "tone", "")
            assert_true(name != "")
            assert_true(
              tone == "success" ||
              tone == "danger" ||
              tone == "warning" ||
              tone == "info" ||
              tone == "muted",
            )
            tag_names.push(name)
          }
          _ => fail("tag must be an object")
        }
      }
    }
    _ => fail("tags must be an array")
  }

  match obj.get("open") {
    Some(Object(om)) => {
      assert_eq(json_str(om, "key", ""), "home")
      match om.get("query") {
        Some(Object(qm)) => {
          assert_true(qm.length() >= 1)
          for _, v in qm {
            match v {
              String(_) | Number(_, ..) | True | False => ()
              _ => fail("open.query values must be flat primitives")
            }
          }
          if id.has_prefix("claim:") {
            assert_eq(json_str(qm, "tab", ""), "claims")
            assert_true(json_str(qm, "claim_id", "") != "")
          } else {
            assert_eq(json_str(qm, "tab", ""), "budgets")
            assert_true(json_str(qm, "budget_id", "") != "")
          }
        }
        _ => fail("open.query must be an object")
      }
    }
    _ => fail("open must be an object")
  }
  (id, title, tag_names)
}

///|
async test "integration: unified-search auth 401, empty term, claim & budget hits, i18n tags, pagination" {
  with_test_server(skip_seed=false, fn(_app, base_url) {
    // 1. Unauthenticated -> 401
    let (unauth_res, _) = @http.get("\{base_url}/api/unified-search?term=2026")
    assert_eq(unauth_res.code, 401)

    // 2. Empty term -> {entries: [], isPaginated: false, cursor: null}
    let (empty_res, empty_body) = @http.get(
      "\{base_url}/api/unified-search?term=",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(empty_res.code, 200)
    let empty_obj = parse_json_obj(empty_body)
    match empty_obj.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => fail("expected empty entries array")
    }
    assert_eq(json_bool(empty_obj, "isPaginated", true), false)
    assert_eq(empty_obj.get("cursor"), Some(Json::null()))

    // 3. Fallback q param hits both claims and budgets (seeded data has "研发" in claims and budgets)
    let (q_res, q_body) = @http.get(
      "\{base_url}/api/unified-search?q=%E7%A0%94%E5%8F%91&limit=20",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(q_res.code, 200)
    let q_obj = parse_json_obj(q_body)
    let mut hit_claim = false
    let mut hit_budget = false
    match q_obj.get("entries") {
      Some(Array(arr)) => {
        assert_true(arr.length() >= 2)
        for item in arr {
          let (id, _, _) = assert_valid_search_entry(item)
          if id.has_prefix("claim:") {
            hit_claim = true
          }
          if id.has_prefix("budget:") {
            hit_budget = true
          }
        }
      }
      _ => fail("expected entries array")
    }
    assert_true(hit_claim)
    assert_true(hit_budget)

    // 4. English Accept-Language returns English tags
    let en_h = auth_headers("admin-tok")
    en_h["Accept-Language"] = "en-US,en;q=0.9"
    let (en_res, en_body) = @http.get(
      "\{base_url}/api/unified-search?term=Q4&limit=10",
      headers=en_h,
    )
    assert_eq(en_res.code, 200)
    let mut saw_en_tag = false
    match parse_json_obj(en_body).get("entries") {
      Some(Array(arr)) => {
        assert_true(arr.length() >= 2)
        for item in arr {
          let (_, _, tag_names) = assert_valid_search_entry(item)
          for tn in tag_names {
            if tn == "Budget" || tn == "Approved" || tn == "Healthy" {
              saw_en_tag = true
            }
          }
        }
      }
      _ => fail("expected English entries")
    }
    assert_true(saw_en_tag)

    // 5. Pagination cursor & limit clamping (5 seeded claims + 3 seeded budgets match "2026" or "BX-")
    let (p1_res, p1_body) = @http.get(
      "\{base_url}/api/unified-search?term=BX-&limit=2",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(p1_res.code, 200)
    let p1_obj = parse_json_obj(p1_body)
    assert_eq(json_bool(p1_obj, "isPaginated", false), true)
    let next_cursor = json_str(p1_obj, "cursor", "")
    assert_eq(next_cursor, "2")
    let seen_ids : Map[String, Bool] = Map([])
    match p1_obj.get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 2)
        for item in arr {
          let (id, _, _) = assert_valid_search_entry(item)
          seen_ids[id] = true
        }
      }
      _ => fail("expected 2 entries on page 1")
    }

    let (p2_res, p2_body) = @http.get(
      "\{base_url}/api/unified-search?term=BX-&limit=2&cursor=2",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(p2_res.code, 200)
    let p2_obj = parse_json_obj(p2_body)
    assert_eq(json_bool(p2_obj, "isPaginated", false), true)
    assert_eq(json_str(p2_obj, "cursor", ""), "4")
    match p2_obj.get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 2)
        for item in arr {
          let (id, _, _) = assert_valid_search_entry(item)
          assert_true(!seen_ids.contains(id))
          seen_ids[id] = true
        }
      }
      _ => fail("expected 2 entries on page 2")
    }

    let (p3_res, p3_body) = @http.get(
      "\{base_url}/api/unified-search?term=BX-&limit=2&cursor=4",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(p3_res.code, 200)
    let p3_obj = parse_json_obj(p3_body)
    assert_eq(json_bool(p3_obj, "isPaginated", true), false)
    assert_eq(p3_obj.get("cursor"), Some(Json::null()))
    match p3_obj.get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 1)
        let (id, _, _) = assert_valid_search_entry(arr[0])
        assert_true(!seen_ids.contains(id))
      }
      _ => fail("expected 1 entry on page 3")
    }

    // limit=0 clamps to 1
    let (clamp_res, clamp_body) = @http.get(
      "\{base_url}/api/unified-search?term=BX-&limit=0",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(clamp_res.code, 200)
    match parse_json_obj(clamp_body).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 1)
      _ => fail("expected clamped limit=1")
    }
  })
}

///|
async test "integration: unified-search permission visibility isolation" {
  with_test_server(skip_seed=true, fn(_app, base_url) {
    // Admin creates a budget
    let (bud_res, bud_body) = @http.post(
      "\{base_url}/api/budgets",
      "{\"name\":\"AlphaSecretBudget\",\"scopeType\":\"department\",\"departmentName\":\"Engineering\",\"periodType\":\"quarterly\",\"periodLabel\":\"2026-Q4\",\"totalAmount\":20000,\"warnPercent\":80}",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(bud_res.code, 201)
    let budget_id = match parse_json_obj(bud_body).get("budget") {
      Some(Object(bm)) => json_str(bm, "id", "")
      _ => fail("missing budget")
    }

    // Employee (userid=10) submits a claim approved by Manager (userid=20); VP (userid=30) is unrelated
    let claim_body = "{\"title\":\"PrivateClaimXYZ99\",\"department\":\"Engineering\",\"budgetId\":\"\{budget_id}\",\"approvers\":[{\"userid\":20,\"nickname\":\"李经理\"}],\"submitNow\":true,\"items\":[{\"category\":\"travel\",\"expenseDate\":\"2026-12-20\",\"description\":\"SecretFlightTicket88\",\"amount\":800,\"invoiceType\":\"vat_normal\",\"taxRate\":0,\"invoiceNo\":\"INV-ISO-99\"}]}"
    let (c_res, _) = @http.post(
      "\{base_url}/api/claims",
      claim_body,
      headers=auth_headers("emp-tok"),
    )
    assert_eq(c_res.code, 201)

    // Unrelated user (vp-tok, userid=30) MUST NOT see employee's claim
    let (vp_res, vp_body) = @http.get(
      "\{base_url}/api/unified-search?term=PrivateClaimXYZ99",
      headers=auth_headers("vp-tok"),
    )
    assert_eq(vp_res.code, 200)
    match parse_json_obj(vp_body).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => fail("expected 0 entries for unrelated user")
    }

    // Applicant (emp-tok) sees own claim (even searching by item description)
    let (emp_res, emp_body) = @http.get(
      "\{base_url}/api/unified-search?term=SecretFlightTicket88",
      headers=auth_headers("emp-tok"),
    )
    assert_eq(emp_res.code, 200)
    match parse_json_obj(emp_body).get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 1)
        let (id, _, _) = assert_valid_search_entry(arr[0])
        assert_true(id.has_prefix("claim:"))
      }
      _ => fail("expected applicant to see own claim")
    }

    // Approver (mgr-tok) sees the claim
    let (mgr_res, mgr_body) = @http.get(
      "\{base_url}/api/unified-search?term=PrivateClaimXYZ99",
      headers=auth_headers("mgr-tok"),
    )
    assert_eq(mgr_res.code, 200)
    match parse_json_obj(mgr_body).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 1)
      _ => fail("expected approver to see claim")
    }

    // Finance (finance-tok) and Admin (admin-tok) see the claim
    let (fin_res, fin_body) = @http.get(
      "\{base_url}/api/unified-search?term=PrivateClaimXYZ99",
      headers=auth_headers("finance-tok"),
    )
    assert_eq(fin_res.code, 200)
    match parse_json_obj(fin_body).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 1)
      _ => fail("expected finance to see claim")
    }

    let (adm_res, adm_body) = @http.get(
      "\{base_url}/api/unified-search?term=PrivateClaimXYZ99",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(adm_res.code, 200)
    match parse_json_obj(adm_body).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 1)
      _ => fail("expected admin to see claim")
    }

    // Budgets remain searchable by regular employee (matches GET /api/budgets)
    let (vb_res, vb_body) = @http.get(
      "\{base_url}/api/unified-search?term=AlphaSecretBudget",
      headers=auth_headers("vp-tok"),
    )
    assert_eq(vb_res.code, 200)
    match parse_json_obj(vb_body).get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 1)
        let (id, _, _) = assert_valid_search_entry(arr[0])
        assert_true(id.has_prefix("budget:"))
      }
      _ => fail("expected budget hit for employee")
    }
  })
}
