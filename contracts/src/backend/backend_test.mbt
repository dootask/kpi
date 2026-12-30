///|
fn bearer_headers(token : String) -> Map[@http.CaseInsensitiveString, String] {
  let h : Map[@http.CaseInsensitiveString, String] = Map([])
  h[@http.CaseInsensitiveString("Authorization")] = "Bearer \{token}"
  h
}

///|
fn json_headers(token? : String) -> Map[@http.CaseInsensitiveString, String] {
  let h : Map[@http.CaseInsensitiveString, String] = Map([])
  h[@http.CaseInsensitiveString("Content-Type")] = "application/json"
  if token is Some(t) {
    h[@http.CaseInsensitiveString("Authorization")] = "Bearer \{t}"
  }
  h
}

///|
fn parse_obj(raw : String) -> Map[String, Json] {
  let j = @json.parse(raw) catch { e => abort("Invalid JSON: \{e}") }
  match j {
    Object(m) => m
    _ => abort("Expected JSON object")
  }
}

///|
fn test_admin() -> @contracts_server.AuthUser {
  {
    userid: 1,
    nickname: "财务管理员",
    email: "admin@dootask.local",
    avatar: "",
    is_admin: true,
    token: "admin-token",
  }
}

///|
fn test_member_a() -> @contracts_server.AuthUser {
  {
    userid: 10,
    nickname: "销售A",
    email: "a@dootask.local",
    avatar: "",
    is_admin: false,
    token: "member-a-token",
  }
}

///|
fn test_member_b() -> @contracts_server.AuthUser {
  {
    userid: 20,
    nickname: "研发B",
    email: "b@dootask.local",
    avatar: "",
    is_admin: false,
    token: "member-b-token",
  }
}

///|
fn test_stranger() -> @contracts_server.AuthUser {
  {
    userid: 99,
    nickname: "路人",
    email: "stranger@dootask.local",
    avatar: "",
    is_admin: false,
    token: "stranger-token",
  }
}

///|
fn install_test_hooks(
  app : @contracts_server.AppState,
  sent : Array[(Int32, String)],
  badges : Map[Int32, Int32],
) -> Unit {
  app.set_auth_hook(
    Some(tok => {
      if tok == "admin-token" {
        Some(test_admin())
      } else if tok == "member-a-token" {
        Some(test_member_a())
      } else if tok == "member-b-token" {
        Some(test_member_b())
      } else if tok == "stranger-token" {
        Some(test_stranger())
      } else {
        None
      }
    }),
  )
  app.set_notify_hook(
    Some((uid, text) => {
      sent.push((uid, text))
      true
    }),
  )
  app.set_badge_hook(
    Some((uid, cnt) => {
      badges[uid] = cnt
    }),
  )
  app.set_projects_hook(
    Some(_ => [
      { id: 101, name: "星辰科技年度运维交付", desc: "核心交付项目" },
      { id: 102, name: "云帆数据中台一期", desc: "" },
    ]),
  )
}

///|
async fn with_test_server(
  skip_seed~ : Bool = false,
  run : async (
    @contracts_server.AppState,
    String,
    Array[(Int32, String)],
    Map[Int32, Int32],
  ) -> Unit,
) -> Unit {
  let tmp = @fs.tmpdir(prefix="contracts_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })

  let sdir = "\{tmp}/public"
  let udir = "\{tmp}/uploads"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir("\{sdir}/assets", permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(udir, permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file(
    "\{sdir}/index.html",
    "<!doctype html><html><body>Contracts SPA</body></html>",
  )
  @fs.write_file("\{sdir}/assets/app.js", "console.log('contracts');")
  @fs.write_file("\{sdir}/assets/app.js.br", "BROTLI_CONTRACTS")
  @fs.write_file(
    "\{sdir}/assets/app.js.gz",
    b"\x1f\x8b\x08\x00\x00\x00\x00\x00\x00\x03\x4b\xce\xcf\x2b\xce\xcf\x49\xd5\xcb\xc9\x4f\xd7\x50\x4f\xce\xcf\x2b\x29\x4a\x4c\x2e\x29\x56\xd7\xb4\x06\x00\x1b\x8a\xc4\xa0\x19\x00\x00\x00",
  )

  let config : @contracts_server.AppConfig = {
    db_path: "\{tmp}/contracts.db",
    uploads_dir: udir,
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "contracts",
    app_secret: "",
    admin_user_ids: [1],
    skip_seed,
    version: "0.2.3",
    dev_bypass_auth: false,
  }
  let app = @contracts_server.AppState::init(config)
  defer app.close()
  let sent : Array[(Int32, String)] = []
  let badges : Map[Int32, Int32] = Map([])
  install_test_hooks(app, sent, badges)

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  defer srv.close()
  let base_url = "http://127.0.0.1:\{srv.addr.port()}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))
    run(app, base_url, sent, badges)
  })
}

///|
fn build_multipart_file_body(
  boundary : String,
  filename : String,
  content_type : String,
  payload : Bytes,
  contract_id~ : String = "",
) -> Bytes {
  let parts : Array[Byte] = []
  let push_str = (s : String) => {
    let b = @utf8.encode(s)
    for i in 0..<b.length() {
      parts.push(b[i])
    }
  }
  if contract_id != "" {
    push_str("--\{boundary}\r\n")
    push_str("Content-Disposition: form-data; name=\"contractId\"\r\n\r\n")
    push_str("\{contract_id}\r\n")
  }
  push_str("--\{boundary}\r\n")
  push_str(
    "Content-Disposition: form-data; name=\"file\"; filename=\"\{filename}\"\r\n",
  )
  push_str("Content-Type: \{content_type}\r\n\r\n")
  for i in 0..<payload.length() {
    parts.push(payload[i])
  }
  push_str("\r\n--\{boundary}--\r\n")
  Bytes::from_array(parts)
}

///|
test "domain calculations: expiry, overdue plans, progress, renewal dates, and alert tiers" {
  let today = "2026-06-15"
  let (st1, od1) = @contracts_server.compute_plan_status(
    "paid",
    "2026-05-01",
    today,
  )
  assert_eq(st1, "paid")
  assert_eq(od1, 0)

  let (st2, od2) = @contracts_server.compute_plan_status(
    "pending",
    "2026-06-05",
    today,
  )
  assert_eq(st2, "overdue")
  assert_eq(od2, 10)

  let plans : Array[@contracts_server.PaymentPlan] = [
    {
      id: "p1",
      contract_id: "c1",
      stage_name: "第1期",
      planned_amount: 30000.0,
      planned_date: "2026-05-01",
      status: "paid",
      effective_status: "paid",
      days_overdue: 0,
      actual_date: Some("2026-05-01"),
      actual_amount: Some(30000.0),
      invoice_status: "billed",
      invoice_no: "FP-1",
      voucher_attachments: [],
      notes: "",
      sort_order: 1,
      created_at: "",
      updated_at: "",
    },
    {
      id: "p2",
      contract_id: "c1",
      stage_name: "第2期",
      planned_amount: 40000.0,
      planned_date: "2026-06-05",
      status: "pending",
      effective_status: "overdue",
      days_overdue: 10,
      actual_date: None,
      actual_amount: None,
      invoice_status: "unbilled",
      invoice_no: "",
      voucher_attachments: [],
      notes: "",
      sort_order: 2,
      created_at: "",
      updated_at: "",
    },
    {
      id: "p3",
      contract_id: "c1",
      stage_name: "第3期",
      planned_amount: 30000.0,
      planned_date: "2026-07-01",
      status: "pending",
      effective_status: "pending",
      days_overdue: 0,
      actual_date: None,
      actual_amount: None,
      invoice_status: "unbilled",
      invoice_no: "",
      voucher_attachments: [],
      notes: "",
      sort_order: 3,
      created_at: "",
      updated_at: "",
    },
  ]

  let metrics = @contracts_server.compute_contract_metrics(
    "active",
    100000.0,
    Some("2026-07-05"),
    30,
    plans,
    today,
  )
  assert_eq(metrics.days_until_expiry, Some(20))
  assert_true(metrics.is_expiring_soon)
  assert_false(metrics.is_expired)
  assert_true(metrics.has_overdue_plan)
  assert_eq(metrics.overdue_plan_count, 1)
  assert_eq(metrics.overdue_amount, 40000.0)
  assert_eq(metrics.paid_amount, 30000.0)
  assert_eq(metrics.unpaid_amount, 70000.0)
  assert_eq(metrics.progress_percent, 30)

  let (rs, re) = @contracts_server.compute_renewal_dates(
    "2025-01-01",
    Some("2025-12-31"),
    "2025-12-10",
  )
  assert_eq(rs, "2026-01-01")
  assert_eq(re, "2026-12-31")

  assert_eq(
    @contracts_server.match_expiry_alert_tier(Some(25), 30, tiers=[30, 15, 7]),
    Some("d30"),
  )
  assert_eq(
    @contracts_server.match_expiry_alert_tier(Some(12), 30, tiers=[30, 15, 7]),
    Some("d15"),
  )
  assert_eq(
    @contracts_server.match_expiry_alert_tier(Some(5), 30, tiers=[30, 15, 7]),
    Some("d7"),
  )
  assert_eq(
    @contracts_server.match_expiry_alert_tier(Some(-2), 30, tiers=[30, 15, 7]),
    Some("expired"),
  )
  assert_eq(@contracts_server.match_overdue_plan_tier(3), Some("d1"))
  assert_eq(@contracts_server.match_overdue_plan_tier(9), Some("d7"))
  assert_eq(@contracts_server.match_overdue_plan_tier(35), Some("d30"))
}

///|
async test "security redlines: 401 without bearer token, health 200, static SPA & missing asset 404" {
  with_test_server(skip_seed=false, (_, base_url, _, _) => {
    // Health endpoint is public
    let (h_res, h_body) = @http.get("\{base_url}/api/health")
    assert_eq(h_res.code, 200)
    let h_obj = parse_obj(h_body.text())
    assert_eq(@contracts_server.json_str(h_obj, "status", ""), "ok")
    assert_eq(@contracts_server.json_str(h_obj, "engine", ""), "moonbit-native")

    // All internal endpoints without Bearer Token must return 401
    let paths = [
      "/api/me",
      "/api/contracts",
      "/api/plans",
      "/api/settings",
      "/api/dootask/projects",
      "/apps/contracts/api/contracts",
    ]
    for p in paths {
      let (r, _) = @http.get("\{base_url}\{p}")
      assert_eq(r.code, 401)
    }

    let (post_r, _) = @http.post(
      "\{base_url}/api/contracts",
      "{\"title\":\"test\",\"counterpartyName\":\"cp\"}",
      headers=json_headers(),
    )
    assert_eq(post_r.code, 401)

    let (exp_r, _) = @http.post(
      "\{base_url}/api/exports",
      "{\"filename\":\"a.xlsx\",\"contentBase64\":\"UEs=\"}",
      headers=json_headers(),
    )
    assert_eq(exp_r.code, 401)

    // Invalid token -> 401
    let (bad_r, _) = @http.get(
      "\{base_url}/api/me",
      headers=bearer_headers("invalid-token"),
    )
    assert_eq(bad_r.code, 401)

    // Static SPA and missing /assets/* 404
    let (idx_r, idx_body) = @http.get("\{base_url}/")
    assert_eq(idx_r.code, 200)
    assert_true(idx_body.text().contains("Contracts SPA"))

    let (js_r, _) = @http.get("\{base_url}/assets/app.js")
    assert_eq(js_r.code, 200)

    let br_headers : Map[@http.CaseInsensitiveString, String] = Map([])
    br_headers[@http.CaseInsensitiveString("Accept-Encoding")] = "gzip, deflate, br"
    let (js_br, _) = @http.get(
      "\{base_url}/assets/app.js",
      headers=br_headers,
    )
    assert_eq(js_br.code, 200)
    assert_eq(
      js_br.headers.get(@http.CaseInsensitiveString("Content-Encoding")),
      Some("br"),
    )
    assert_eq(
      js_br.headers.get(@http.CaseInsensitiveString("Vary")),
      Some("Accept-Encoding"),
    )

    let gz_headers : Map[@http.CaseInsensitiveString, String] = Map([])
    gz_headers[@http.CaseInsensitiveString("Accept-Encoding")] = "gzip"
    let (js_gz, _) = @http.get(
      "\{base_url}/assets/app.js",
      headers=gz_headers,
    )
    assert_eq(js_gz.code, 200)
    assert_eq(
      js_gz.headers.get(@http.CaseInsensitiveString("Content-Encoding")),
      Some("gzip"),
    )
    assert_eq(
      js_gz.headers.get(@http.CaseInsensitiveString("Vary")),
      Some("Accept-Encoding"),
    )

    let (miss_r, _) = @http.get("\{base_url}/assets/does-not-exist.js")
    assert_eq(miss_r.code, 404)
  })
}

///|
async test "contract CRUD, auto numbering HT-YYYY-NNN, one-click renewal, and payment plan actual recording" {
  with_test_server(skip_seed=true, (_, base_url, _, _) => {
    // 1. Create contract with auto contractNo and 2 plans (1 overdue, 1 future)
    let create_payload =
      #|{
      #|  "title": "企业年度服务合同",
      #|  "direction": "receivable",
      #|  "category": "maintenance",
      #|  "counterpartyName": "测试客户有限公司",
      #|  "totalAmount": 200000,
      #|  "signDate": "2026-01-01",
      #|  "startDate": "2026-01-01",
      #|  "endDate": "2026-12-31",
      #|  "plans": [
      #|    { "stageName": "第1期 50% 首付款", "plannedAmount": 100000, "plannedDate": "2020-01-15" },
      #|    { "stageName": "第2期 50% 尾款", "plannedAmount": 100000, "plannedDate": "2099-06-01" }
      #|  ]
      #|}
    let (c_res, c_body) = @http.post(
      "\{base_url}/api/contracts",
      create_payload,
      headers=json_headers(token="admin-token"),
    )
    assert_eq(c_res.code, 201)
    let c_root = parse_obj(c_body.text())
    let contract = match c_root.get("contract") {
      Some(Object(m)) => m
      _ => abort("missing contract")
    }
    let cid = @contracts_server.json_str(contract, "id", "")
    let cno = @contracts_server.json_str(contract, "contractNo", "")
    assert_true(cno.has_prefix("HT-"))
    assert_true(cno.has_suffix("-001"))

    let plans = match contract.get("plans") {
      Some(Array(arr)) => arr
      _ => abort("missing plans")
    }
    assert_eq(plans.length(), 2)
    let p1_id = match plans[0] {
      Object(pm) => @contracts_server.json_str(pm, "id", "")
      _ => abort("missing p1")
    }

    // Initially p1 is overdue (plannedDate 2020-01-15)
    let init_metrics = match contract.get("metrics") {
      Some(Object(m)) => m
      _ => abort("missing metrics")
    }
    assert_eq(@contracts_server.json_int(init_metrics, "overduePlanCount", 0), 1)
    assert_eq(@contracts_server.json_double(init_metrics, "paidAmount", -1.0), 0.0)

    // 2. Record actual payment on p1 -> contract paidAmount becomes 100000, progress 50%, overduePlanCount 0
    let (up_res, up_body) = @http.request(
      "\{base_url}/api/plans/\{p1_id}",
      @http.Patch,
      json_headers(token="admin-token"),
      "{\"status\":\"paid\",\"actualDate\":\"2026-01-14\",\"actualAmount\":100000,\"invoiceStatus\":\"billed\",\"invoiceNo\":\"FP-001\"}",
    )
    assert_eq(up_res.code, 200)
    let up_root = parse_obj(up_body.text())
    let updated_contract = match up_root.get("contract") {
      Some(Object(m)) => m
      _ => abort("missing updated contract")
    }
    let m2 = match updated_contract.get("metrics") {
      Some(Object(m)) => m
      _ => abort("missing updated metrics")
    }
    assert_eq(@contracts_server.json_double(m2, "paidAmount", 0.0), 100000.0)
    assert_eq(@contracts_server.json_double(m2, "unpaidAmount", 0.0), 100000.0)
    assert_eq(@contracts_server.json_int(m2, "progressPercent", 0), 50)
    assert_eq(@contracts_server.json_int(m2, "overduePlanCount", -1), 0)

    // 3. Add a 3rd plan via POST /api/contracts/:id/plans
    let (add_p_res, _) = @http.post(
      "\{base_url}/api/contracts/\{cid}/plans",
      "{\"stageName\":\"增项款\",\"plannedAmount\":20000,\"plannedDate\":\"2099-08-01\"}",
      headers=json_headers(token="admin-token"),
    )
    assert_eq(add_p_res.code, 201)

    // 4. One-click renewal -> auto generates HT-YYYY-002 with extended dates & linked renewedFromId
    let (rn_res, rn_body) = @http.post(
      "\{base_url}/api/contracts/\{cid}/renew",
      "{}",
      headers=json_headers(token="admin-token"),
    )
    assert_eq(rn_res.code, 201)
    let rn_root = parse_obj(rn_body.text())
    let renewed = match rn_root.get("contract") {
      Some(Object(m)) => m
      _ => abort("missing renewed")
    }
    let rn_no = @contracts_server.json_str(renewed, "contractNo", "")
    assert_true(rn_no.has_suffix("-002"))
    assert_eq(@contracts_server.json_str(renewed, "renewedFromId", ""), cid)
    assert_eq(@contracts_server.json_str(renewed, "renewedFromNo", ""), cno)
    assert_eq(@contracts_server.json_str(renewed, "startDate", ""), "2027-01-01")
    assert_eq(@contracts_server.json_str(renewed, "endDate", ""), "2027-12-31")
    let rn_plans = match renewed.get("plans") {
      Some(Array(arr)) => arr
      _ => abort("missing renewed plans")
    }
    assert_eq(rn_plans.length(), 1)

    // 5. Duplicate contractNo rejected with 400
    let (dup_res, _) = @http.post(
      "\{base_url}/api/contracts",
      "{\"contractNo\":\"\{cno}\",\"title\":\"重复编号\",\"counterpartyName\":\"甲方\"}",
      headers=json_headers(token="admin-token"),
    )
    assert_eq(dup_res.code, 400)

    // 6. Status transition & delete
    let (patch_res, patch_body) = @http.request(
      "\{base_url}/api/contracts/\{cid}",
      @http.Patch,
      json_headers(token="admin-token"),
      "{\"status\":\"completed\"}",
    )
    assert_eq(patch_res.code, 200)
    let p_obj = parse_obj(patch_body.text())
    let p_ctr = match p_obj.get("contract") {
      Some(Object(m)) => m
      _ => abort("missing contract")
    }
    assert_eq(@contracts_server.json_str(p_ctr, "status", ""), "completed")

    let (del_res, _) = @http.request(
      "\{base_url}/api/contracts/\{cid}",
      @http.Delete,
      bearer_headers("admin-token"),
      "",
    )
    assert_eq(del_res.code, 200)

    let (gone_res, _) = @http.get(
      "\{base_url}/api/contracts/\{cid}",
      headers=bearer_headers("admin-token"),
    )
    assert_eq(gone_res.code, 404)
  })
}

///|
async test "permission isolation: admin vs owner vs CC vs stranger" {
  with_test_server(skip_seed=true, (_, base_url, _, _) => {
    // Member A creates a contract CC'd to Member B
    let (c1_res, c1_body) = @http.post(
      "\{base_url}/api/contracts",
      "{\"title\":\"销售A合同\",\"counterpartyName\":\"客户甲\",\"totalAmount\":50000,\"ccUserIds\":[20],\"ccUsers\":[{\"userid\":20,\"nickname\":\"研发B\"}]}",
      headers=json_headers(token="member-a-token"),
    )
    assert_eq(c1_res.code, 201)
    let c1_id = match parse_obj(c1_body.text()).get("contract") {
      Some(Object(m)) => @contracts_server.json_str(m, "id", "")
      _ => abort("missing c1")
    }

    // Admin creates a private contract
    let (c2_res, _) = @http.post(
      "\{base_url}/api/contracts",
      "{\"title\":\"管理员采购合同\",\"direction\":\"payable\",\"counterpartyName\":\"供应商乙\",\"totalAmount\":80000}",
      headers=json_headers(token="admin-token"),
    )
    assert_eq(c2_res.code, 201)

    // Admin sees 2, Member A sees 1, Member B (CC) sees 1, Stranger sees 0
    let (_, adm_list) = @http.get(
      "\{base_url}/api/contracts",
      headers=bearer_headers("admin-token"),
    )
    assert_eq(@contracts_server.json_int(parse_obj(adm_list.text()), "total", 0), 2)

    let (_, a_list) = @http.get(
      "\{base_url}/api/contracts",
      headers=bearer_headers("member-a-token"),
    )
    assert_eq(@contracts_server.json_int(parse_obj(a_list.text()), "total", 0), 1)

    let (_, b_list) = @http.get(
      "\{base_url}/api/contracts",
      headers=bearer_headers("member-b-token"),
    )
    assert_eq(@contracts_server.json_int(parse_obj(b_list.text()), "total", 0), 1)

    let (_, s_list) = @http.get(
      "\{base_url}/api/contracts",
      headers=bearer_headers("stranger-token"),
    )
    assert_eq(@contracts_server.json_int(parse_obj(s_list.text()), "total", 0), 0)

    // Member B (CC) can GET c1 (200) but cannot PATCH c1 (403)
    let (b_get, _) = @http.get(
      "\{base_url}/api/contracts/\{c1_id}",
      headers=bearer_headers("member-b-token"),
    )
    assert_eq(b_get.code, 200)

    let (b_patch, _) = @http.request(
      "\{base_url}/api/contracts/\{c1_id}",
      @http.Patch,
      json_headers(token="member-b-token"),
      "{\"title\":\"越权修改\"}",
    )
    assert_eq(b_patch.code, 403)

    // Stranger cannot GET c1 (403)
    let (s_get, _) = @http.get(
      "\{base_url}/api/contracts/\{c1_id}",
      headers=bearer_headers("stranger-token"),
    )
    assert_eq(s_get.code, 403)

    // Non-admin cannot PATCH /api/settings (403)
    let (non_adm_set, _) = @http.request(
      "\{base_url}/api/settings",
      @http.Patch,
      json_headers(token="member-a-token"),
      "{\"enabled\":false}",
    )
    assert_eq(non_adm_set.code, 403)
  })
}

///|
async test "upload security blocks .svg/.html/.js/.php/.exe and disguised scripts (400), and one-time short link returns 404 on 2nd GET" {
  with_test_server(skip_seed=true, (_, base_url, _, _) => {
    let boundary = "----ContractsTestBoundary123"
    let mp_headers = () => {
      let h : Map[@http.CaseInsensitiveString, String] = Map([])
      h[@http.CaseInsensitiveString("Authorization")] = "Bearer admin-token"
      h[@http.CaseInsensitiveString("Content-Type")] =
        "multipart/form-data; boundary=\{boundary}"
      h
    }

    // 1. Blocked dangerous files must return 400
    let dangerous_cases : Array[(String, String, Bytes)] = [
      ("evil.svg", "image/svg+xml", @utf8.encode("<svg onload=alert(1)></svg>")),
      ("xss.html", "text/html", @utf8.encode("<script>alert(1)</script>")),
      ("payload.js", "application/javascript", @utf8.encode("alert(1)")),
      ("shell.php", "application/x-httpd-php", @utf8.encode("<?php echo 1; ?>")),
      ("malware.exe", "application/octet-stream", @utf8.encode("MZ9000")),
      (
        "disguised.txt",
        "text/plain",
        @utf8.encode("hello <script>alert(1)</script>"),
      ),
      (
        "fake.pdf",
        "application/pdf",
        @utf8.encode("not-really-a-pdf-header"),
      ),
    ]
    for item in dangerous_cases {
      let (fname, ct, data) = item
      let body = build_multipart_file_body(boundary, fname, ct, data)
      let (res, _) = @http.post(
        "\{base_url}/api/uploads",
        body,
        headers=mp_headers(),
      )
      assert_eq(res.code, 400)
    }

    // 2. Valid PDF upload succeeds (201)
    let pdf_bytes = @utf8.encode("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF")
    let ok_body = build_multipart_file_body(
      boundary,
      "contract-scan.pdf",
      "application/pdf",
      pdf_bytes,
    )
    let (up_res, up_text) = @http.post(
      "\{base_url}/api/uploads",
      ok_body,
      headers=mp_headers(),
    )
    assert_eq(up_res.code, 201)
    let file_obj = match parse_obj(up_text.text()).get("file") {
      Some(Object(m)) => m
      _ => abort("missing uploaded file")
    }
    let file_id = @contracts_server.json_str(file_obj, "id", "")
    assert_true(file_id.has_prefix("upl_"))

    // 3. Sign 60s one-time download link -> 1st GET returns 200 with exact bytes, 2nd GET returns 404
    let (sign_res, sign_body) = @http.post(
      "\{base_url}/api/downloads/sign",
      "{\"fileId\":\"\{file_id}\"}",
      headers=json_headers(token="admin-token"),
    )
    assert_eq(sign_res.code, 200)
    let dl_url = @contracts_server.json_str(parse_obj(sign_body.text()), "url", "")
    assert_true(dl_url.has_prefix("/apps/contracts/api/downloads/"))

    let (dl1_res, dl1_data) = @http.get("\{base_url}\{dl_url}")
    assert_eq(dl1_res.code, 200)
    assert_eq(dl1_data.binary(), pdf_bytes)

    // 2nd GET on same one-time short link MUST return 404
    let (dl2_res, _) = @http.get("\{base_url}\{dl_url}")
    assert_eq(dl2_res.code, 404)

    // 4. POST /api/exports (SheetJS base64 .xlsx PK zip) -> 1st GET 200, 2nd GET 404
    let fake_xlsx_bytes = Bytes::from_array([
      b'\x50', b'\x4B', b'\x03', b'\x04', b'\x14', b'\x00', b'\x00', b'\x00',
    ])
    let b64 = @plugin_kit.base64_encode(fake_xlsx_bytes)
    let (ex_res, ex_body) = @http.post(
      "\{base_url}/api/exports",
      "{\"filename\":\"contracts-2026-12-25.xlsx\",\"contentBase64\":\"\{b64}\"}",
      headers=json_headers(token="admin-token"),
    )
    assert_eq(ex_res.code, 200)
    let ex_url = @contracts_server.json_str(parse_obj(ex_body.text()), "url", "")
    let (ex_dl1, ex_data1) = @http.get("\{base_url}\{ex_url}")
    assert_eq(ex_dl1.code, 200)
    assert_eq(ex_data1.binary(), fake_xlsx_bytes)
    let (ex_dl2, _) = @http.get("\{base_url}\{ex_url}")
    assert_eq(ex_dl2.code, 404)
  })
}

///|
async test "100% v0.1.0 SQLite schema & uploads compatibility on in-place upgrade" {
  let tmp = @fs.tmpdir(prefix="contracts_v010_compat_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })

  let db_path = "\{tmp}/contracts.db"
  let uploads_dir = "\{tmp}/uploads"
  @fs.mkdir(uploads_dir, permission=0o755, recursive=true, allow_exist=true)

  // Step 1: Create a v0.1.0 database directly using the exact v0.1.0 DDL & data
  let legacy_conn = @sqlite3.Connection::open(db_path) catch {
    e => abort("open legacy db failed: \{@debug.to_string(e)}")
  }
  let legacy_sql =
    #|PRAGMA journal_mode = WAL;
    #|PRAGMA foreign_keys = ON;
    #|CREATE TABLE contracts (
    #|  id TEXT PRIMARY KEY,
    #|  contract_no TEXT NOT NULL UNIQUE,
    #|  title TEXT NOT NULL,
    #|  direction TEXT NOT NULL DEFAULT 'receivable',
    #|  category TEXT NOT NULL DEFAULT 'sales',
    #|  status TEXT NOT NULL DEFAULT 'active',
    #|  counterparty_name TEXT NOT NULL DEFAULT '',
    #|  counterparty_contact TEXT NOT NULL DEFAULT '',
    #|  our_entity TEXT NOT NULL DEFAULT '',
    #|  currency TEXT NOT NULL DEFAULT 'CNY',
    #|  total_amount REAL NOT NULL DEFAULT 0,
    #|  sign_date TEXT NOT NULL DEFAULT '',
    #|  start_date TEXT NOT NULL DEFAULT '',
    #|  end_date TEXT,
    #|  auto_renew INTEGER NOT NULL DEFAULT 0,
    #|  remind_days_before INTEGER NOT NULL DEFAULT 30,
    #|  owner_id INTEGER NOT NULL DEFAULT 1,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  owner_avatar TEXT NOT NULL DEFAULT '',
    #|  cc_user_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  cc_users_json TEXT NOT NULL DEFAULT '[]',
    #|  project_id INTEGER,
    #|  project_name TEXT NOT NULL DEFAULT '',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  attachments_json TEXT NOT NULL DEFAULT '[]',
    #|  renewed_from_id TEXT,
    #|  renewed_from_no TEXT,
    #|  created_by INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE payment_plans (
    #|  id TEXT PRIMARY KEY,
    #|  contract_id TEXT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
    #|  stage_name TEXT NOT NULL,
    #|  planned_amount REAL NOT NULL DEFAULT 0,
    #|  planned_date TEXT NOT NULL,
    #|  status TEXT NOT NULL DEFAULT 'pending',
    #|  actual_date TEXT,
    #|  actual_amount REAL,
    #|  invoice_status TEXT NOT NULL DEFAULT 'unbilled',
    #|  invoice_no TEXT NOT NULL DEFAULT '',
    #|  voucher_attachments_json TEXT NOT NULL DEFAULT '[]',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE alert_logs (
    #|  dedup_key TEXT PRIMARY KEY,
    #|  alert_type TEXT NOT NULL,
    #|  contract_id TEXT NOT NULL,
    #|  plan_id TEXT,
    #|  sent_at TEXT NOT NULL
    #|);
    #|CREATE TABLE uploaded_files (
    #|  id TEXT PRIMARY KEY,
    #|  contract_id TEXT,
    #|  kind TEXT NOT NULL,
    #|  original_name TEXT NOT NULL,
    #|  stored_name TEXT NOT NULL,
    #|  mime_type TEXT NOT NULL,
    #|  size INTEGER NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE sys_settings (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL
    #|);
    #|INSERT INTO contracts VALUES (
    #|  'ctr_legacy_001', 'HT-2026-009', '旧版0.1.0历史合同', 'receivable', 'sales', 'active',
    #|  '旧版客户集团', '张三 13800001111', '本公司', 'CNY', 500000,
    #|  '2026-01-10', '2026-01-10', '2026-12-31', 1, 30,
    #|  1, '财务管理员', '', '[10]', '[{"userid":10,"nickname":"销售A"}]',
    #|  101, '历史关联项目', '历史备注',
    #|  '[{"id":"upl_0123456789abcdef0123","name":"scan.pdf","size":16,"mimeType":"application/pdf","url":"/apps/contracts/api/uploads/upl_0123456789abcdef0123","kind":"file"}]',
    #|  NULL, NULL, 1, '2026-01-10T00:00:00.000Z', '2026-01-10T00:00:00.000Z'
    #|);
    #|INSERT INTO payment_plans VALUES (
    #|  'pln_legacy_001', 'ctr_legacy_001', '旧版首期款', 250000, '2026-02-01',
    #|  'paid', '2026-01-30', 250000, 'billed', 'FP-OLD-01', '[]', '已核销', 1,
    #|  '2026-01-10T00:00:00.000Z', '2026-01-30T00:00:00.000Z'
    #|);
    #|INSERT INTO uploaded_files VALUES (
    #|  'upl_0123456789abcdef0123', 'ctr_legacy_001', 'file', 'scan.pdf',
    #|  'upl_0123456789abcdef0123.pdf', 'application/pdf', 16, '2026-01-10T00:00:00.000Z'
    #|);
    #|INSERT INTO sys_settings VALUES ('alert_settings', '{"enabled":true,"expiryAlertsEnabled":true,"overdueAlertsEnabled":false,"defaultRemindDays":45,"tiers":[45,15,7]}');
    #|INSERT INTO sys_settings VALUES ('contract_seq_2026', '9');
  let mut rem : StringView = legacy_sql[:]
  while true {
    match (legacy_conn.prepare_next(rem) catch {
      e => abort("legacy sql: \{@debug.to_string(e)}")
    }) {
      None => break
      Some((st, rest)) => {
        while (st.step() catch {
          e => abort("legacy step: \{@debug.to_string(e)}")
        }) {
          ()
        }
        st.finalize() catch { _ => () }
        rem = rest
      }
    }
  }
  legacy_conn.close() catch { _ => () }

  let legacy_pdf = @utf8.encode("%PDF-1.4\nlegacy!")
  @fs.write_file("\{uploads_dir}/upl_0123456789abcdef0123.pdf", legacy_pdf)

  // Step 2: Open with v0.2.0 Store (skip_seed=false must NOT overwrite or add demo rows because count > 0)
  let store = @contracts_server.Store::open(db_path, skip_seed=false)
  defer store.close()
  assert_eq(store.count_contracts(), 1)

  let loaded = match store.get_contract_by_id("ctr_legacy_001") {
    Some(c) => c
    None => abort("legacy contract missing")
  }
  assert_eq(loaded.contract_no, "HT-2026-009")
  assert_eq(loaded.title, "旧版0.1.0历史合同")
  assert_eq(loaded.total_amount, 500000.0)
  assert_eq(loaded.metrics.paid_amount, 250000.0)
  assert_eq(loaded.metrics.progress_percent, 50)
  assert_eq(loaded.project_id, Some(101))
  assert_eq(loaded.attachments.length(), 1)
  assert_eq(loaded.cc_user_ids, [10])

  // Alert settings preserved verbatim
  let settings = store.get_alert_settings()
  assert_true(settings.enabled)
  assert_false(settings.overdue_alerts_enabled)
  assert_eq(settings.default_remind_days, 45)
  assert_eq(settings.tiers, [45, 15, 7])

  // Contract number sequence continues cleanly from 9 -> 10
  let next_no = store.next_contract_no(year="2026")
  assert_eq(next_no, "HT-2026-010")

  // Uploaded file record intact
  let urec = match store.get_uploaded_file_record("upl_0123456789abcdef0123") {
    Some(r) => r
    None => abort("legacy upload missing")
  }
  assert_eq(urec.original_name, "scan.pdf")
  assert_eq(urec.stored_name, "upl_0123456789abcdef0123.pdf")
}

///|
async test "alert scan deduplication, tier progression, badge sync, seed, projects proxy, and CSV export" {
  with_test_server(skip_seed=true, (app, base_url, sent, badges) => {
    let body : Map[String, Json] = Map([])
    body["title"] = Json::string("即将到期且逾期合同")
    body["direction"] = Json::string("receivable")
    body["category"] = Json::string("sales")
    body["counterpartyName"] = Json::string("星辰科技")
    body["totalAmount"] = Json::number(100000.0)
    body["startDate"] = Json::string("2025-07-01")
    body["endDate"] = Json::string("2026-06-25") // 10 days from 2026-06-15 -> d15
    body["remindDaysBefore"] = Json::number(30.0)
    body["ownerId"] = Json::number(10.0)
    body["ownerName"] = Json::string("销售A")
    body["ccUserIds"] = Json::array([Json::number(20.0)])
    let plan_obj : Map[String, Json] = Map([])
    plan_obj["stageName"] = Json::string("第1期回款")
    plan_obj["plannedAmount"] = Json::number(50000.0)
    plan_obj["plannedDate"] = Json::string("2026-06-10") // 5 days overdue -> d1
    body["plans"] = Json::array([Json::object(plan_obj)])
    let _ = app.store.create_contract(body, test_admin())

    // 1st scan: 1 expiry alert + 1 overdue alert -> sent to owner (10) & CC (20) = 4 messages
    let r1 = app.run_alert_scan(today="2026-06-15")
    assert_eq(r1.expiry_alerts, 1)
    assert_eq(r1.overdue_alerts, 1)
    assert_eq(sent.length(), 4)
    assert_true(sent[0].1.contains("open-micro-app"))
    assert_eq(badges.get(10), Some(1))
    assert_eq(badges.get(20), Some(0))

    // 2nd scan same day: completely deduplicated
    let r2 = app.run_alert_scan(today="2026-06-15")
    assert_eq(r2.expiry_alerts, 0)
    assert_eq(r2.overdue_alerts, 0)
    assert_eq(sent.length(), 4)

    // 5 days later (2026-06-20): expiry enters d7 (5d left), overdue enters d7 (10d overdue)
    let r3 = app.run_alert_scan(today="2026-06-20")
    assert_eq(r3.expiry_alerts, 1)
    assert_eq(r3.overdue_alerts, 1)
    assert_eq(sent.length(), 8)

    // DooTask projects proxy
    let (proj_res, proj_body) = @http.get(
      "\{base_url}/api/dootask/projects",
      headers=bearer_headers("admin-token"),
    )
    assert_eq(proj_res.code, 200)
    let proj_items = match parse_obj(proj_body.text()).get("items") {
      Some(Array(a)) => a
      _ => abort("missing projects")
    }
    assert_eq(proj_items.length(), 2)

    // CSV export compat -> 1st GET 200 with UTF-8 BOM, 2nd GET 404
    let (csv_res, csv_body) = @http.post(
      "\{base_url}/api/contracts/export",
      "{\"format\":\"csv\"}",
      headers=json_headers(token="admin-token"),
    )
    assert_eq(csv_res.code, 200)
    let csv_meta = parse_obj(csv_body.text())
    assert_eq(@contracts_server.json_str(csv_meta, "format", ""), "csv")
    let csv_url = @contracts_server.json_str(csv_meta, "url", "")
    let (cd1, cd1_body) = @http.get("\{base_url}\{csv_url}")
    assert_eq(cd1.code, 200)
    assert_true(cd1_body.text().contains("即将到期且逾期合同"))
    let (cd2, _) = @http.get("\{base_url}\{csv_url}")
    assert_eq(cd2.code, 404)
  })
}

///|
async test "default seed creates 5 realistic sample contracts with overdue and expiring KPIs" {
  with_test_server(skip_seed=false, (_, base_url, _, _) => {
    let (res, body) = @http.get(
      "\{base_url}/api/contracts?includePlans=true",
      headers=bearer_headers("admin-token"),
    )
    assert_eq(res.code, 200)
    let root = parse_obj(body.text())
    assert_eq(@contracts_server.json_int(root, "total", 0), 5)
    let kpi = match root.get("kpi") {
      Some(Object(m)) => m
      _ => abort("missing kpi")
    }
    assert_true(@contracts_server.json_int(kpi, "overduePlanCount", 0) >= 2)
    assert_true(@contracts_server.json_int(kpi, "expiring30Count", 0) >= 2)
    let items = match root.get("items") {
      Some(Array(a)) => a
      _ => abort("missing items")
    }
    assert_eq(items.length(), 5)
    // includePlans=true includes plans array
    let has_plans = match items[0] {
      Object(m) => m.contains("plans")
      _ => false
    }
    assert_true(has_plans)
  })
}

///|
async test "unified-search: auth, entity hits, permission isolation, pagination, i18n, and contract" {
  with_test_server(skip_seed=false, (_, base_url, _, _) => {
    // 1. Unauthenticated -> 401
    let (unauth, _) = @http.get("\{base_url}/api/unified-search?term=HT")
    assert_eq(unauth.code, 401)

    // 2. Empty term -> empty entries, isPaginated=false
    let (empty_r, empty_b) = @http.get(
      "\{base_url}/api/unified-search?term=",
      headers=bearer_headers("admin-token"),
    )
    assert_eq(empty_r.code, 200)
    let empty_obj = parse_obj(empty_b.text())
    assert_eq(@contracts_server.json_bool(empty_obj, "isPaginated", true), false)
    let empty_entries = match empty_obj.get("entries") {
      Some(Array(a)) => a
      _ => abort("missing entries")
    }
    assert_eq(empty_entries.length(), 0)

    // 3. Create a private contract owned by member A, CC'd to member B
    let create_payload =
      #|{
      #|  "title": "极光量子专属采购合同",
      #|  "counterpartyName": "极光量子有限公司",
      #|  "direction": "payable",
      #|  "category": "procurement",
      #|  "status": "active",
      #|  "totalAmount": 98000,
      #|  "ownerId": 10,
      #|  "ownerName": "销售A",
      #|  "ccUserIds": [20],
      #|  "plans": [
      #|    {"stageName": "极光首付款里程碑", "plannedAmount": 49000, "plannedDate": "2026-08-01", "invoiceStatus": "billed"}
      #|  ]
      #|}
    let (cr, cb) = @http.post(
      "\{base_url}/api/contracts",
      create_payload,
      headers=json_headers(token="member-a-token"),
    )
    assert_eq(cr.code, 201)
    let created_id = match parse_obj(cb.text()).get("contract") {
      Some(Object(c)) => @contracts_server.json_str(c, "id", "")
      _ => abort("missing created contract")
    }

    // 4. Owner (member A) & CC (member B) & Admin see the contract + matching payment plan
    for tok in ["admin-token", "member-a-token", "member-b-token"] {
      let (sr, sb) = @http.get(
        "\{base_url}/api/unified-search?term=%E6%9E%81%E5%85%89&limit=10",
        headers=bearer_headers(tok),
      )
      assert_eq(sr.code, 200)
      let sobj = parse_obj(sb.text())
      let entries = match sobj.get("entries") {
        Some(Array(a)) => a
        _ => abort("missing entries")
      }
      // 1 contract + 1 payment plan matching "极光"
      assert_eq(entries.length(), 2)
      let e0 = match entries[0] {
        Object(m) => m
        _ => abort("entry not object")
      }
      assert_eq(@contracts_server.json_str(e0, "id", ""), created_id)
      assert_eq(
        @contracts_server.json_str(e0, "title", ""),
        "极光量子专属采购合同",
      )
      let tags = match e0.get("tags") {
        Some(Array(t)) => t
        _ => abort("missing tags")
      }
      assert_true(tags.length() >= 1 && tags.length() <= 3)
      let open = match e0.get("open") {
        Some(Object(o)) => o
        _ => abort("missing open")
      }
      assert_eq(@contracts_server.json_str(open, "key", ""), "home")
      let oq = match open.get("query") {
        Some(Object(q)) => q
        _ => abort("missing open.query")
      }
      assert_eq(@contracts_server.json_str(oq, "contract_id", ""), created_id)
    }

    // 5. Stranger (userid 99) MUST NOT see member A's contract or admin's seeded contracts
    let (str_r, str_b) = @http.get(
      "\{base_url}/api/unified-search?term=%E6%9E%81%E5%85%89",
      headers=bearer_headers("stranger-token"),
    )
    assert_eq(str_r.code, 200)
    let str_entries = match parse_obj(str_b.text()).get("entries") {
      Some(Array(a)) => a
      _ => abort("missing entries")
    }
    assert_eq(str_entries.length(), 0)

    // 6. Payment plan invoice_no hit (FP-20260118-001 from seed)
    let (inv_r, inv_b) = @http.get(
      "\{base_url}/api/unified-search?q=FP-20260118-001",
      headers=bearer_headers("admin-token"),
    )
    assert_eq(inv_r.code, 200)
    let inv_entries = match parse_obj(inv_b.text()).get("entries") {
      Some(Array(a)) => a
      _ => abort("missing entries")
    }
    assert_eq(inv_entries.length(), 1)

    // 7. Pagination with limit=2 & cursor & Accept-Language: en
    let en_headers = bearer_headers("admin-token")
    en_headers[@http.CaseInsensitiveString("Accept-Language")] = "en-US"
    let (p1_r, p1_b) = @http.get(
      "\{base_url}/api/unified-search?term=HT-&limit=2&cursor=0",
      headers=en_headers,
    )
    assert_eq(p1_r.code, 200)
    let p1 = parse_obj(p1_b.text())
    assert_eq(@contracts_server.json_bool(p1, "isPaginated", false), true)
    assert_eq(@contracts_server.json_str(p1, "cursor", ""), "2")
    let p1_entries = match p1.get("entries") {
      Some(Array(a)) => a
      _ => abort("missing p1 entries")
    }
    assert_eq(p1_entries.length(), 2)
    // Verify English tag tone/name
    let first_tag_name = match p1_entries[0] {
      Object(m) =>
        match m.get("tags") {
          Some(Array(ts)) =>
            match ts[0] {
              Object(t0) => @contracts_server.json_str(t0, "name", "")
              _ => ""
            }
          _ => ""
        }
      _ => ""
    }
    assert_true(
      first_tag_name == "Receivable" ||
      first_tag_name == "Payable" ||
      first_tag_name == "Framework",
    )

    let (p2_r, p2_b) = @http.get(
      "\{base_url}/api/unified-search?term=HT-&limit=2&cursor=2",
      headers=en_headers,
    )
    assert_eq(p2_r.code, 200)
    let p2_entries = match parse_obj(p2_b.text()).get("entries") {
      Some(Array(a)) => a
      _ => abort("missing p2 entries")
    }
    assert_eq(p2_entries.length(), 2)
  })
}
