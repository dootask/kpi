///|
/// Comprehensive unit & HTTP integration tests for DooTask Seals & Stamping Ledger backend.

///|
async fn with_test_server(
  skip_seed~ : Bool = true,
  f : async (AppState, String) -> Unit,
) -> Unit {
  let suffix = @plugin_kit.random_hex(6)
  let base_dir = "/tmp/dootask-seals-test-\{suffix}"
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
    b"<!doctype html><html><body>SEALS_SPA</body></html>",
  )
  @fs.write_file(
    "\{static_dir}/assets/app.js",
    b"console.log('seals-plain');",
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
    db_path: "\{base_dir}/seals.db",
    uploads_dir,
    static_dir,
    dootask_server: "http://127.0.0.1:9",
    app_id: "seals",
    app_secret: "",
    admin_user_ids: [1],
    default_alert_dialog_id: 500,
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
            nickname: "印章管理员",
            email: "admin@test.local",
            avatar: "",
            is_admin: true,
            token: tok,
          })
        "keeper-tok" =>
          Some({
            userid: 2,
            nickname: "沈保管",
            email: "keeper@test.local",
            avatar: "",
            is_admin: false,
            token: tok,
          })
        "emp-tok" =>
          Some({
            userid: 10,
            nickname: "张申请人",
            email: "emp@test.local",
            avatar: "",
            is_admin: false,
            token: tok,
          })
        "mgr-tok" =>
          Some({
            userid: 20,
            nickname: "李部门长",
            email: "mgr@test.local",
            avatar: "",
            is_admin: false,
            token: tok,
          })
        "legal-tok" =>
          Some({
            userid: 30,
            nickname: "赵法务",
            email: "legal@test.local",
            avatar: "",
            is_admin: false,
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
async fn api_json(
  meth : String,
  url : String,
  token~ : String? = None,
  body~ : Json? = None,
) -> (Int, Map[String, Json]) {
  let headers : Map[@http.CaseInsensitiveString, String] = Map([])
  match token {
    Some(t) => headers["Authorization"] = "Bearer \{t}"
    None => ()
  }
  let (resp, data) = match meth {
    "GET" => @http.get(url, headers~)
    "POST" => {
      headers["Content-Type"] = "application/json"
      let payload = match body {
        Some(j) => j.stringify()
        None => "{}"
      }
      @http.post(url, payload, headers~)
    }
    "PUT" => {
      headers["Content-Type"] = "application/json"
      let payload = match body {
        Some(j) => j.stringify()
        None => "{}"
      }
      @http.put(url, payload, headers~)
    }
    _ => @http.get(url, headers~)
  }
  let raw = data.text()
  let parsed = @json.parse(raw) catch { _ => Json::object(Map([])) }
  let obj = match parsed {
    Object(m) => m
    _ => Map([])
  }
  (resp.code, obj)
}

///|
test "domain: sequential usage numbers, ms date helper, and overdue calculation" {
  assert_eq(format_usage_no(2026, 1), "SEAL-2026-0001")
  assert_eq(format_usage_no(2026, 42), "SEAL-2026-0042")
  assert_eq(format_request_no(2026, 7), "REQ-2026-0007")

  // Verify millisecond timestamp formatting (2026-06-15T00:00:00Z = 1781481600000 ms)
  let ms = @plugin_kit.datetime_to_unix_ms(2026, 6, 15)
  assert_eq(today_iso_date(now_ms=ms), "2026-06-15")
  assert_eq(current_prc_year(now_ms=ms), 2026)

  // Overdue outing metrics
  let base_ms = @plugin_kit.datetime_to_unix_ms(2026, 12, 26, hour=12)
  let out_iso = @plugin_kit.format_iso_ms(base_ms - 30L * 3_600_000L)
  let due_past = @plugin_kit.format_iso_ms(base_ms - 5L * 3_600_000L)
  let due_future = @plugin_kit.format_iso_ms(base_ms + 5L * 3_600_000L)

  let (ov1, hrs1, bor1) = compute_outing_metrics(
    "checked_out",
    out_iso,
    due_past,
    now_ms=base_ms,
  )
  assert_true(ov1)
  assert_eq(hrs1, 5)
  assert_eq(bor1, 30)

  let (ov2, hrs2, bor2) = compute_outing_metrics(
    "checked_out",
    out_iso,
    due_future,
    now_ms=base_ms,
  )
  assert_true(!ov2)
  assert_eq(hrs2, 0)
  assert_eq(bor2, 30)
}

///|
async test "http: auth 401 guard, health, static .br/.gz negotiation, and seed data" {
  with_test_server(skip_seed=false, fn(_app, base_url) {
    // 1. Public health
    let (h_code, h_body) = api_json("GET", "\{base_url}/api/health")
    assert_eq(h_code, 200)
    assert_eq(json_str(h_body, "service", ""), "seals")

    // 2. Unauthenticated API must return 401
    let (u_code, _) = api_json("GET", "\{base_url}/api/requests")
    assert_eq(u_code, 401)
    let (u_code2, _) = api_json("GET", "\{base_url}/apps/seals/api/seals")
    assert_eq(u_code2, 401)

    // 3. Static SPA with Brotli & Gzip negotiation + Vary: Accept-Encoding
    let br_headers : Map[@http.CaseInsensitiveString, String] = Map([])
    br_headers["Accept-Encoding"] = "br, gzip"
    let (br_resp, br_data) = @http.get(
      "\{base_url}/apps/seals/assets/app.js",
      headers=br_headers,
    )
    assert_eq(br_resp.code, 200)
    assert_eq(br_resp.headers.get("content-encoding").unwrap_or(""), "br")
    assert_true(
      br_resp.headers.get("vary").unwrap_or("").to_lower().contains("accept-encoding"),
    )
    assert_eq(br_data.text(), "BR_PRECOMPRESSED_BYTES")

    let gz_headers : Map[@http.CaseInsensitiveString, String] = Map([])
    gz_headers["Accept-Encoding"] = "gzip"
    let (gz_resp, gz_data) = @http.get(
      "\{base_url}/assets/app.js",
      headers=gz_headers,
    )
    assert_eq(gz_resp.code, 200)
    assert_eq(gz_resp.headers.get("content-encoding").unwrap_or(""), "gzip")
    assert_eq(gz_data.text(), "GZ_PRECOMPRESSED_BYTES")

    // Missing /assets/* returns 404 (not SPA index.html)
    let (miss_resp, _) = @http.get("\{base_url}/assets/does-not-exist.js")
    assert_eq(miss_resp.code, 404)

    // 4. Verify seeded 5 seals (1 overdue outing) & 5 requests
    let (s_code, s_body) = api_json(
      "GET",
      "\{base_url}/api/seals",
      token=Some("admin-tok"),
    )
    assert_eq(s_code, 200)
    let seals_arr = match s_body.get("items") {
      Some(Array(a)) => a
      _ => []
    }
    assert_eq(seals_arr.length(), 5)

    let (r_code, r_body) = api_json(
      "GET",
      "\{base_url}/api/requests",
      token=Some("admin-tok"),
    )
    assert_eq(r_code, 200)
    let reqs_arr = match r_body.get("items") {
      Some(Array(a)) => a
      _ => []
    }
    assert_eq(reqs_arr.length(), 5)

    // Verify seeded overdue outing count >= 1
    let (o_code, o_body) = api_json(
      "GET",
      "\{base_url}/api/outings",
      token=Some("admin-tok"),
    )
    assert_eq(o_code, 200)
    assert_eq(json_int(o_body, "overdueCount", 0), 1)
  })
}

///|
async test "workflow: multi-level approval, sequential usage_no, and HTTP 409 PROOF_REQUIRED gate" {
  with_test_server(skip_seed=true, fn(_app, base_url) {
    // 1. Admin creates a seal with requireProof = true
    let seal_payload : Map[String, Json] = Map([])
    seal_payload["sealCode"] = Json::string("GZ-100")
    seal_payload["name"] = Json::string("测试公章")
    seal_payload["sealType"] = Json::string("company_seal")
    seal_payload["entityName"] = Json::string("星河测试公司")
    seal_payload["keeperId"] = Json::number(2.0)
    seal_payload["keeperName"] = Json::string("沈保管")
    seal_payload["allowOuting"] = Json::boolean(true)
    seal_payload["requireProof"] = Json::boolean(true)

    let (c_code, c_body) = api_json(
      "POST",
      "\{base_url}/api/seals",
      token=Some("admin-tok"),
      body=Some(Json::object(seal_payload)),
    )
    assert_eq(c_code, 201)
    let seal_id = match c_body.get("seal") {
      Some(Object(m)) => json_str(m, "id", "")
      _ => ""
    }
    assert_true(seal_id != "")

    // 2. Employee submits onsite request with 2-level approval (mgr -> legal)
    let step1 : Map[String, Json] = Map([])
    step1["roleLabel"] = Json::string("部门负责人")
    step1["approverId"] = Json::number(20.0)
    step1["approverName"] = Json::string("李部门长")
    let step2 : Map[String, Json] = Map([])
    step2["roleLabel"] = Json::string("法务/印章保管人")
    step2["approverId"] = Json::number(30.0)
    step2["approverName"] = Json::string("赵法务")

    let req_body : Map[String, Json] = Map([])
    req_body["mode"] = Json::string("onsite")
    req_body["sealIds"] = Json::array([Json::string(seal_id)])
    req_body["docTitle"] = Json::string("年度技术服务协议")
    req_body["docType"] = Json::string("contract")
    req_body["counterparty"] = Json::string("蓝海软件有限公司")
    req_body["amount"] = Json::number(380000.0)
    req_body["copies"] = Json::number(2.0)
    req_body["stampMethod"] = Json::string("both")
    req_body["approvalSteps"] = Json::array([
      Json::object(step1),
      Json::object(step2),
    ])

    let (r1_code, r1_body) = api_json(
      "POST",
      "\{base_url}/api/requests",
      token=Some("emp-tok"),
      body=Some(Json::object(req_body)),
    )
    assert_eq(r1_code, 201)
    let req1_id = match r1_body.get("request") {
      Some(Object(m)) => json_str(m, "id", "")
      _ => ""
    }

    // Wrong approver (legal tries before mgr) -> 403
    let (bad_app_code, _) = api_json(
      "POST",
      "\{base_url}/api/requests/\{req1_id}/approve",
      token=Some("legal-tok"),
      body=Some(Json::object(Map([]))),
    )
    assert_eq(bad_app_code, 403)

    // Level 1 approve by mgr -> still pending, moves to legal
    let (a1_code, a1_body) = api_json(
      "POST",
      "\{base_url}/api/requests/\{req1_id}/approve",
      token=Some("mgr-tok"),
      body=Some(Json::object(Map([("comment", Json::string("部门同意"))]))),
    )
    assert_eq(a1_code, 200)
    match a1_body.get("request") {
      Some(Object(m)) => {
        assert_eq(json_str(m, "status", ""), "pending")
        assert_eq(json_int(m, "currentApproverId", 0), 30)
      }
      _ => fail("expected request object")
    }

    // Level 2 approve by legal -> becomes approved
    let (a2_code, a2_body) = api_json(
      "POST",
      "\{base_url}/api/requests/\{req1_id}/approve",
      token=Some("legal-tok"),
      body=Some(Json::object(Map([("comment", Json::string("法务合规通过"))]))),
    )
    assert_eq(a2_code, 200)
    match a2_body.get("request") {
      Some(Object(m)) => assert_eq(json_str(m, "status", ""), "approved")
      _ => fail("expected request object")
    }

    // Custodian confirms stamping -> issues SEAL-YYYY-0001
    let (ex_code, ex_body) = api_json(
      "POST",
      "\{base_url}/api/requests/\{req1_id}/execute",
      token=Some("keeper-tok"),
    )
    assert_eq(ex_code, 200)
    let expected_year = current_prc_year()
    let usage1 = match ex_body.get("request") {
      Some(Object(m)) => {
        assert_eq(json_str(m, "status", ""), "stamped")
        json_str(m, "usageNo", "")
      }
      _ => ""
    }
    assert_eq(usage1, format_usage_no(expected_year, 1))

    // Attempt to archive WITHOUT stamped proof -> MUST return HTTP 409 PROOF_REQUIRED!
    let (arc_fail_code, arc_fail_body) = api_json(
      "POST",
      "\{base_url}/api/requests/\{req1_id}/archive",
      token=Some("keeper-tok"),
      body=Some(Json::object(Map([]))),
    )
    assert_eq(arc_fail_code, 409)
    assert_eq(json_str(arc_fail_body, "code", ""), "PROOF_REQUIRED")

    // Upload valid PNG proof scan via multipart
    let boundary = "----SealsTestBoundary123"
    let png_bytes : Bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde"
    let mp_head = "--\{boundary}\r\nContent-Disposition: form-data; name=\"kind\"\r\n\r\nproof\r\n--\{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"stamped-proof.png\"\r\nContent-Type: image/png\r\n\r\n"
    let mp_tail = "\r\n--\{boundary}--\r\n"
    let buf = @buffer.new()
    buf.write_bytes(@utf8.encode(mp_head))
    buf.write_bytes(png_bytes)
    buf.write_bytes(@utf8.encode(mp_tail))

    let up_headers : Map[@http.CaseInsensitiveString, String] = Map([])
    up_headers["Authorization"] = "Bearer keeper-tok"
    up_headers["Content-Type"] = "multipart/form-data; boundary=\{boundary}"
    let (up_resp, up_data) = @http.post(
      "\{base_url}/api/uploads",
      buf.to_bytes(),
      headers=up_headers,
    )
    assert_eq(up_resp.code, 201)
    let up_json = @json.parse(up_data.text()) catch { _ => Json::null() }
    let proof_file_id = match up_json {
      Object(m) =>
        match m.get("file") {
          Some(Object(fm)) => json_str(fm, "id", "")
          _ => ""
        }
      _ => ""
    }
    assert_true(proof_file_id != "")

    // Archive WITH proof scan -> succeeds!
    let arc_ok_body : Map[String, Json] = Map([])
    arc_ok_body["proofFileIds"] = Json::array([Json::string(proof_file_id)])
    let (arc_ok_code, arc_ok_res) = api_json(
      "POST",
      "\{base_url}/api/requests/\{req1_id}/archive",
      token=Some("keeper-tok"),
      body=Some(Json::object(arc_ok_body)),
    )
    assert_eq(arc_ok_code, 200)
    match arc_ok_res.get("request") {
      Some(Object(m)) => assert_eq(json_str(m, "status", ""), "archived")
      _ => fail("expected archived request")
    }

    // Second request confirms continuous sequential numbering SEAL-YYYY-0002
    let (r2_code, r2_body) = api_json(
      "POST",
      "\{base_url}/api/requests",
      token=Some("emp-tok"),
      body=Some(Json::object(req_body)),
    )
    assert_eq(r2_code, 201)
    let req2_id = match r2_body.get("request") {
      Some(Object(m)) => json_str(m, "id", "")
      _ => ""
    }
    let _ = api_json(
      "POST",
      "\{base_url}/api/requests/\{req2_id}/approve",
      token=Some("admin-tok"),
    )
    let _ = api_json(
      "POST",
      "\{base_url}/api/requests/\{req2_id}/approve",
      token=Some("admin-tok"),
    )
    let (ex2_code, ex2_body) = api_json(
      "POST",
      "\{base_url}/api/requests/\{req2_id}/execute",
      token=Some("keeper-tok"),
    )
    assert_eq(ex2_code, 200)
    let usage2 = match ex2_body.get("request") {
      Some(Object(m)) => json_str(m, "usageNo", "")
      _ => ""
    }
    assert_eq(usage2, format_usage_no(expected_year, 2))
  })
}

///|
async test "locks: HTTP 409 SEAL_CHECKED_OUT mutex, HTTP 409 SEAL_DISABLED freeze, and overdue scan" {
  with_test_server(skip_seed=true, fn(app, base_url) {
    let group_alerts : Array[(Int32, String)] = []
    app.set_group_notify_hook(
      Some(fn(dlg, msg) {
        group_alerts.push((dlg, msg))
        true
      }),
    )

    // Create outing-capable seal
    let s_body : Map[String, Json] = Map([])
    s_body["sealCode"] = Json::string("HT-200")
    s_body["name"] = Json::string("合同专用章")
    s_body["sealType"] = Json::string("contract_seal")
    s_body["entityName"] = Json::string("星河科技")
    s_body["keeperId"] = Json::number(2.0)
    s_body["keeperName"] = Json::string("沈保管")
    s_body["allowOuting"] = Json::boolean(true)
    s_body["requireProof"] = Json::boolean(false)
    let (_, s_res) = api_json(
      "POST",
      "\{base_url}/api/seals",
      token=Some("admin-tok"),
      body=Some(Json::object(s_body)),
    )
    let seal_id = match s_res.get("seal") {
      Some(Object(m)) => json_str(m, "id", "")
      _ => ""
    }

    // Create two outing requests BEFORE either is checked out (to test execution-time race mutex too)
    let past_due = @plugin_kit.format_iso_ms(
      @plugin_kit.now_ms() - 4L * 3_600_000L,
    )
    let make_outing = fn(title : String) -> Json {
      let m : Map[String, Json] = Map([])
      m["mode"] = Json::string("outing")
      m["sealIds"] = Json::array([Json::string(seal_id)])
      m["docTitle"] = Json::string(title)
      m["docType"] = Json::string("contract")
      m["expectedReturnAt"] = Json::string(past_due)
      m["outingLocation"] = Json::string("客户总部签约室")
      m["companionName"] = Json::string("赵法务")
      Json::object(m)
    }

    let (o1_code, o1_res) = api_json(
      "POST",
      "\{base_url}/api/requests",
      token=Some("emp-tok"),
      body=Some(make_outing("外带签约 A")),
    )
    assert_eq(o1_code, 201)
    let o1_id = match o1_res.get("request") {
      Some(Object(m)) => json_str(m, "id", "")
      _ => ""
    }

    let (o2_code, o2_res) = api_json(
      "POST",
      "\{base_url}/api/requests",
      token=Some("mgr-tok"),
      body=Some(make_outing("外带签约 B")),
    )
    assert_eq(o2_code, 201)
    let o2_id = match o2_res.get("request") {
      Some(Object(m)) => json_str(m, "id", "")
      _ => ""
    }

    // Approve both
    let _ = api_json(
      "POST",
      "\{base_url}/api/requests/\{o1_id}/approve",
      token=Some("admin-tok"),
    )
    let _ = api_json(
      "POST",
      "\{base_url}/api/requests/\{o2_id}/approve",
      token=Some("admin-tok"),
    )

    // Execute checkout for Request 1 -> succeeds and locks seal
    let (ex1_code, ex1_res) = api_json(
      "POST",
      "\{base_url}/api/requests/\{o1_id}/execute",
      token=Some("keeper-tok"),
    )
    assert_eq(ex1_code, 200)
    match ex1_res.get("request") {
      Some(Object(m)) => assert_eq(json_str(m, "status", ""), "checked_out")
      _ => fail("expected checked_out")
    }

    // Execution-time mutex lock: executing Request 2 MUST return HTTP 409 SEAL_CHECKED_OUT!
    let (ex2_code, ex2_res) = api_json(
      "POST",
      "\{base_url}/api/requests/\{o2_id}/execute",
      token=Some("keeper-tok"),
    )
    assert_eq(ex2_code, 409)
    assert_eq(json_str(ex2_res, "code", ""), "SEAL_CHECKED_OUT")

    // Submission-time mutex lock: creating Request 3 for checked-out seal MUST return HTTP 409 SEAL_CHECKED_OUT!
    let (o3_code, o3_res) = api_json(
      "POST",
      "\{base_url}/api/requests",
      token=Some("emp-tok"),
      body=Some(make_outing("外带签约 C")),
    )
    assert_eq(o3_code, 409)
    assert_eq(json_str(o3_res, "code", ""), "SEAL_CHECKED_OUT")

    // Overdue scan triggers group alert & deduplicates on 2nd run
    let scan1 = app.run_overdue_scan()
    assert_eq(scan1.overdue_outings, 1)
    assert_true(scan1.alerts_sent >= 1)
    assert_eq(group_alerts.length(), 1)

    let scan2 = app.run_overdue_scan()
    assert_eq(scan2.overdue_outings, 1)
    assert_eq(scan2.alerts_sent, 0)

    // Custodian inspects and returns Request 1 -> releases seal back to in_stock
    let ret_body : Map[String, Json] = Map([])
    ret_body["returnCondition"] = Json::string("intact")
    ret_body["returnNote"] = Json::string("验章无损入库")
    let (ret_code, ret_res) = api_json(
      "POST",
      "\{base_url}/api/requests/\{o1_id}/return",
      token=Some("keeper-tok"),
      body=Some(Json::object(ret_body)),
    )
    assert_eq(ret_code, 200)
    match ret_res.get("request") {
      Some(Object(m)) => assert_eq(json_str(m, "status", ""), "archived")
      _ => fail("expected archived after return when require_proof=false")
    }

    // Disable / report lost seal -> blocks new request & execution with HTTP 409 SEAL_DISABLED!
    let dis_body : Map[String, Json] = Map([])
    dis_body["status"] = Json::string("disabled")
    dis_body["reason"] = Json::string("印章边缘磨损报废停用")
    let (dis_code, _) = api_json(
      "POST",
      "\{base_url}/api/seals/\{seal_id}/status",
      token=Some("admin-tok"),
      body=Some(Json::object(dis_body)),
    )
    assert_eq(dis_code, 200)

    let (blk_create_code, blk_create_res) = api_json(
      "POST",
      "\{base_url}/api/requests",
      token=Some("emp-tok"),
      body=Some(make_outing("停用后尝试申请")),
    )
    assert_eq(blk_create_code, 409)
    assert_eq(json_str(blk_create_res, "code", ""), "SEAL_DISABLED")

    let (blk_exec_code, blk_exec_res) = api_json(
      "POST",
      "\{base_url}/api/requests/\{o2_id}/execute",
      token=Some("keeper-tok"),
    )
    assert_eq(blk_exec_code, 409)
    assert_eq(json_str(blk_exec_res, "code", ""), "SEAL_DISABLED")
  })
}

///|
async test "security: reject SVG/HTML XSS upload and enforce 60s one-time download short link" {
  with_test_server(skip_seed=true, fn(_app, base_url) {
    let boundary = "----SealsSecBoundary"
    let upload_file = async fn(
      filename : String,
      ctype : String,
      content : Bytes,
    ) -> (Int, String) {
      let head = "--\{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"\{filename}\"\r\nContent-Type: \{ctype}\r\n\r\n"
      let tail = "\r\n--\{boundary}--\r\n"
      let buf = @buffer.new()
      buf.write_bytes(@utf8.encode(head))
      buf.write_bytes(content)
      buf.write_bytes(@utf8.encode(tail))
      let headers : Map[@http.CaseInsensitiveString, String] = Map([])
      headers["Authorization"] = "Bearer emp-tok"
      headers["Content-Type"] = "multipart/form-data; boundary=\{boundary}"
      let (resp, data) = @http.post(
        "\{base_url}/api/uploads",
        buf.to_bytes(),
        headers~,
      )
      (resp.code, data.text())
    }

    // 1. Reject SVG XSS
    let (svg_code, _) = upload_file(
      "evil.svg",
      "image/svg+xml",
      b"<svg onload=alert(1)></svg>",
    )
    assert_eq(svg_code, 400)

    // 2. Reject HTML XSS
    let (html_code, _) = upload_file(
      "evil.html",
      "text/html",
      b"<html><script>alert(1)</script></html>",
    )
    assert_eq(html_code, 400)

    // 3. Accept valid PDF and verify one-time short link consumes on 1st GET & returns 404 on 2nd GET
    let pdf_bytes = b"%PDF-1.4\n1 0 obj <<>> endobj\n%%EOF\n"
    let (pdf_code, pdf_txt) = upload_file(
      "contract-scan.pdf",
      "application/pdf",
      pdf_bytes,
    )
    assert_eq(pdf_code, 201)
    let pdf_json = @json.parse(pdf_txt) catch { _ => Json::null() }
    let file_id = match pdf_json {
      Object(m) =>
        match m.get("file") {
          Some(Object(fm)) => json_str(fm, "id", "")
          _ => ""
        }
      _ => ""
    }
    assert_true(file_id != "")

    let (lnk_code, lnk_body) = api_json(
      "POST",
      "\{base_url}/api/uploads/\{file_id}/link",
      token=Some("emp-tok"),
      body=Some(Json::object(Map([("inline", Json::boolean(true))]))),
    )
    assert_eq(lnk_code, 200)
    let dl_path = json_str(lnk_body, "url", "")
    assert_true(dl_path.has_prefix("/apps/seals/api/downloads/"))

    // 1st GET succeeds with exact bytes
    let (get1, d1) = @http.get("\{base_url}\{dl_path}")
    assert_eq(get1.code, 200)
    assert_eq(d1.binary(), pdf_bytes)

    // 2nd GET MUST return 404 (one-time link consumed)
    let (get2, _) = @http.get("\{base_url}\{dl_path}")
    assert_eq(get2.code, 404)
  })
}

///|
async fn api_json_with_lang(
  url : String,
  token~ : String? = None,
  accept_language~ : String? = None,
) -> (Int, Map[String, Json]) {
  let headers : Map[@http.CaseInsensitiveString, String] = Map([])
  match token {
    Some(t) => headers["Authorization"] = "Bearer \{t}"
    None => ()
  }
  match accept_language {
    Some(lang) => headers["Accept-Language"] = lang
    None => ()
  }
  let (resp, data) = @http.get(url, headers~)
  let raw = data.text()
  let parsed = @json.parse(raw) catch { _ => Json::object(Map([])) }
  let obj = match parsed {
    Object(m) => m
    _ => Map([])
  }
  (resp.code, obj)
}

///|
async test "search: federated unified-search auth, empty term, entities, visibility, pagination, and i18n" {
  with_test_server(skip_seed=true, fn(_app, base_url) {
    // 1. Unauthenticated -> HTTP 401
    let (unauth_code, _) = api_json(
      "GET",
      "\{base_url}/api/unified-search?term=test",
    )
    assert_eq(unauth_code, 401)

    // 2. Empty term -> {entries: [], isPaginated: false, cursor: null}
    let (empty_code, empty_body) = api_json(
      "GET",
      "\{base_url}/api/unified-search?term=%20%20%20",
      token=Some("admin-tok"),
    )
    assert_eq(empty_code, 200)
    match empty_body.get("entries") {
      Some(Array(a)) => assert_eq(a.length(), 0)
      _ => fail("expected entries array")
    }
    assert_eq(json_bool(empty_body, "isPaginated", true), false)
    match empty_body.get("cursor") {
      Some(Null) => ()
      _ => fail("expected null cursor for empty term")
    }

    let (blank_code, blank_body) = api_json(
      "GET",
      "\{base_url}/api/unified-search?term=",
      token=Some("admin-tok"),
    )
    assert_eq(blank_code, 200)
    match blank_body.get("entries") {
      Some(Array(a)) => assert_eq(a.length(), 0)
      _ => fail("expected entries array for blank term")
    }
    assert_eq(json_bool(blank_body, "isPaginated", true), false)
    match blank_body.get("cursor") {
      Some(Null) => ()
      _ => fail("expected null cursor for blank term")
    }

    // 3. Seed test seals & requests via API
    let create_seal = async fn(
      code : String,
      name : String,
      stype : String,
      entity : String,
    ) -> String {
      let body : Map[String, Json] = Map([])
      body["sealCode"] = Json::string(code)
      body["name"] = Json::string(name)
      body["sealType"] = Json::string(stype)
      body["entityName"] = Json::string(entity)
      body["keeperId"] = Json::number(2.0)
      body["keeperName"] = Json::string("沈保管")
      body["allowOuting"] = Json::boolean(true)
      body["requireProof"] = Json::boolean(true)
      let (st, res) = api_json(
        "POST",
        "\{base_url}/api/seals",
        token=Some("admin-tok"),
        body=Some(Json::object(body)),
      )
      assert_eq(st, 201)
      match res.get("seal") {
        Some(Object(m)) => json_str(m, "id", "")
        _ => ""
      }
    }

    let seal1_id = create_seal(
      "QZ-001",
      "量子星河公司公章",
      "company_seal",
      "量子星河科技",
    )
    let seal2_id = create_seal(
      "QZ-002",
      "量子星河合同专用章",
      "contract_seal",
      "量子星河科技",
    )

    let step_mgr : Map[String, Json] = Map([])
    step_mgr["roleLabel"] = Json::string("部门审批")
    step_mgr["approverId"] = Json::number(20.0)
    step_mgr["approverName"] = Json::string("李部门长")

    let make_req = async fn(
      tok : String,
      title : String,
      counterparty : String,
      reason : String,
      seal_id : String,
    ) -> String {
      let body : Map[String, Json] = Map([])
      body["mode"] = Json::string("onsite")
      body["sealIds"] = Json::array([Json::string(seal_id)])
      body["docTitle"] = Json::string(title)
      body["docType"] = Json::string("contract")
      body["counterparty"] = Json::string(counterparty)
      body["reason"] = Json::string(reason)
      body["approvalSteps"] = Json::array([Json::object(step_mgr)])
      let (st, res) = api_json(
        "POST",
        "\{base_url}/api/requests",
        token=Some(tok),
        body=Some(Json::object(body)),
      )
      assert_eq(st, 201)
      match res.get("request") {
        Some(Object(m)) => json_str(m, "id", "")
        _ => ""
      }
    }

    let req1_id = make_req(
      "emp-tok",
      "量子星河年度云服务合同",
      "极光数据公司",
      "年度采购项目签约用印",
      seal1_id,
    )
    let req2_id = make_req(
      "mgr-tok",
      "量子星河保密补充协议",
      "远景实验室",
      "研发保密协议签署",
      seal2_id,
    )
    assert_true(req1_id != "" && req2_id != "")

    // 4. Admin searches "量子星河" -> hits 2 requests + 2 seals = 4 entries
    let encoded_kw = "%E9%87%8F%E5%AD%90%E6%98%9F%E6%B2%B3"
    let (s_code, s_body) = api_json_with_lang(
      "\{base_url}/api/unified-search?term=\{encoded_kw}&limit=10",
      token=Some("admin-tok"),
      accept_language=Some("zh-CN"),
    )
    assert_eq(s_code, 200)
    let entries = match s_body.get("entries") {
      Some(Array(a)) => a
      _ => []
    }
    assert_eq(entries.length(), 4)
    assert_eq(json_bool(s_body, "isPaginated", true), false)
    match s_body.get("cursor") {
      Some(Null) => ()
      _ => fail("expected null cursor on last page")
    }

    let valid_tones = ["success", "danger", "warning", "info", "muted"]
    let mut saw_request = false
    let mut saw_seal = false
    for item in entries {
      match item {
        Object(m) => {
          let eid = json_str(m, "id", "")
          assert_true(json_str(m, "title", "") != "")
          assert_true(json_str(m, "desc", "") != "")
          assert_true(json_str(m, "activity", "") != "")
          assert_eq(json_str(m, "icon", "x"), "")
          match m.get("tags") {
            Some(Array(tags)) => {
              assert_true(tags.length() <= 3 && tags.length() >= 1)
              for tag in tags {
                match tag {
                  Object(tm) => {
                    assert_true(json_str(tm, "name", "") != "")
                    let tone = json_str(tm, "tone", "")
                    assert_true(valid_tones.contains(tone))
                  }
                  _ => fail("tag must be object")
                }
              }
            }
            _ => fail("expected tags array")
          }
          match m.get("open") {
            Some(Object(om)) => {
              assert_eq(json_str(om, "key", ""), "home")
              match om.get("query") {
                Some(Object(qm)) =>
                  if eid.has_prefix("request:") {
                    saw_request = true
                    assert_true(json_str(qm, "requestId", "") != "")
                    assert_true(json_str(qm, "tab", "") != "")
                  } else if eid.has_prefix("seal:") {
                    saw_seal = true
                    assert_eq(json_str(qm, "tab", ""), "seals")
                    assert_true(json_str(qm, "sealId", "") != "")
                  } else {
                    fail("unexpected entry id prefix: \{eid}")
                  }
                _ => fail("expected open.query object")
              }
            }
            _ => fail("expected open object")
          }
        }
        _ => fail("entry must be object")
      }
    }
    assert_true(saw_request && saw_seal)

    // 5. English Accept-Language & q parameter fallback
    let (en_code, en_body) = api_json_with_lang(
      "\{base_url}/api/unified-search?q=QZ-001&limit=5",
      token=Some("admin-tok"),
      accept_language=Some("en-US,en;q=0.9"),
    )
    assert_eq(en_code, 200)
    match en_body.get("entries") {
      Some(Array(a)) => {
        assert_eq(a.length(), 2) // req1 (uses QZ-001) + seal1 (QZ-001)
        let mut saw_en_seal_tag = false
        for item in a {
          if item is Object(m) && json_str(m, "id", "") == "seal:\{seal1_id}" {
            if m.get("tags") is Some(Array(tags)) {
              for tag in tags {
                if tag is Object(tm) && json_str(tm, "name", "") == "Seal" {
                  saw_en_seal_tag = true
                }
              }
            }
          }
        }
        assert_true(saw_en_seal_tag)
      }
      _ => fail("expected entries array")
    }

    // 6. Permission visibility isolation:
    // legal-tok (userid 30) is NOT admin, NOT keeper, NOT applicant, NOT approver of req1/req2.
    // Searching "量子星河" should only return the 2 seals and 0 private requests!
    let (iso_code, iso_body) = api_json(
      "GET",
      "\{base_url}/api/unified-search?term=\{encoded_kw}&limit=10",
      token=Some("legal-tok"),
    )
    assert_eq(iso_code, 200)
    match iso_body.get("entries") {
      Some(Array(a)) => {
        assert_eq(a.length(), 2)
        for item in a {
          if item is Object(m) {
            assert_true(json_str(m, "id", "").has_prefix("seal:"))
          }
        }
      }
      _ => fail("expected entries array for legal-tok")
    }

    // emp-tok (userid 10) sees only their own req1 + 2 seals = 3 (not mgr-tok's req2)
    let (emp_code, emp_body) = api_json(
      "GET",
      "\{base_url}/api/unified-search?term=\{encoded_kw}&limit=10",
      token=Some("emp-tok"),
    )
    assert_eq(emp_code, 200)
    match emp_body.get("entries") {
      Some(Array(a)) => {
        assert_eq(a.length(), 3)
        for item in a {
          if item is Object(m) {
            assert_true(json_str(m, "id", "") != "request:\{req2_id}")
          }
        }
      }
      _ => fail("expected entries array for emp-tok")
    }

    // 7. Pagination cursor & limit clamping (4 total entries -> pages of size 2)
    let (p1_code, p1_body) = api_json(
      "GET",
      "\{base_url}/api/unified-search?term=\{encoded_kw}&limit=2&cursor=0",
      token=Some("admin-tok"),
    )
    assert_eq(p1_code, 200)
    assert_eq(json_bool(p1_body, "isPaginated", false), true)
    let next_cursor = json_str(p1_body, "cursor", "")
    assert_eq(next_cursor, "2")
    let p1_ids : Array[String] = []
    match p1_body.get("entries") {
      Some(Array(a)) => {
        assert_eq(a.length(), 2)
        for item in a {
          if item is Object(m) {
            p1_ids.push(json_str(m, "id", ""))
          }
        }
      }
      _ => fail("expected page 1 entries")
    }

    let (p2_code, p2_body) = api_json(
      "GET",
      "\{base_url}/api/unified-search?term=\{encoded_kw}&limit=2&cursor=\{next_cursor}",
      token=Some("admin-tok"),
    )
    assert_eq(p2_code, 200)
    assert_eq(json_bool(p2_body, "isPaginated", true), false)
    match p2_body.get("cursor") {
      Some(Null) => ()
      _ => fail("expected null cursor on final page")
    }
    match p2_body.get("entries") {
      Some(Array(a)) => {
        assert_eq(a.length(), 2)
        for item in a {
          if item is Object(m) {
            let id2 = json_str(m, "id", "")
            assert_true(!p1_ids.contains(id2))
          }
        }
      }
      _ => fail("expected page 2 entries")
    }

    // Clamp limit=0 -> 1
    let (cl_code, cl_body) = api_json(
      "GET",
      "\{base_url}/api/unified-search?term=\{encoded_kw}&limit=0",
      token=Some("admin-tok"),
    )
    assert_eq(cl_code, 200)
    assert_eq(json_bool(cl_body, "isPaginated", false), true)
    assert_eq(json_str(cl_body, "cursor", ""), "1")
    match cl_body.get("entries") {
      Some(Array(a)) => assert_eq(a.length(), 1)
      _ => fail("expected 1 entry when limit clamped to 1")
    }
  })
}
