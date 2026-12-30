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
fn test_qa_user() -> @test_hub_server.AuthUser {
  {
    userid: 101,
    nickname: "林质检",
    email: "qa@company.com",
    avatar: "/uploads/qa.png",
    is_admin: true,
    token: "dta_valid_qa_token",
  }
}

///|
async fn with_test_server(
  skip_seed~ : Bool = false,
  run : async (
    @test_hub_server.AppState,
    String,
    Array[(String, Int32, String)],
    Array[(Int32, Int32)],
  ) -> Unit,
) -> Unit {
  let tmp = @fs.tmpdir(prefix="test_hub_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })

  let sdir = "\{tmp}/public"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir("\{sdir}/assets", permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file(
    "\{sdir}/index.html",
    "<!doctype html><html><body>Test Hub SPA</body></html>",
  )
  @fs.write_file("\{sdir}/assets/app.js", "console.log('test-hub ok');")
  @fs.write_file("\{sdir}/assets/precomp.js", "console.log('raw');")
  @fs.write_file("\{sdir}/assets/precomp.js.br", "FAKE_BROTLI_BYTES")
  @fs.write_file("\{sdir}/assets/precomp.js.gz", "FAKE_GZIP_BYTES")

  let config : @test_hub_server.AppConfig = {
    db_path: "\{tmp}/test-hub.db",
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "test-hub",
    app_secret: "",
    version: "0.1.2",
    admin_user_ids: [101],
    skip_seed,
    dev_bypass_auth: false,
  }
  let app = @test_hub_server.AppState::init(config)
  defer app.close()

  let sent_msgs : Array[(String, Int32, String)] = []
  let badge_updates : Array[(Int32, Int32)] = []

  app.set_auth_hook(
    Some(tok => if tok == "dta_valid_qa_token" { Some(test_qa_user()) } else { None }),
  )
  app.set_projects_hook(
    Some(_ => [
      { id: 501, name: "电商交易核心系统", desc: "", is_demo: false },
      { id: 502, name: "企业开放平台 API", desc: "", is_demo: false },
    ]),
  )
  app.set_tasks_hook(
    Some((_, project_id, task_id) => {
      if task_id == Some(8801) || project_id == Some(@test_hub_server.DEMO_PROJECT_ID) {
        [
          {
            id: 8801,
            project_id: @test_hub_server.DEMO_PROJECT_ID,
            name: "[Bug] 支付回调高并发窗口重复发放权益（已修复）",
            complete_at: Some("2026-12-25 10:00:00"),
            completed: true,
          },
        ]
      } else {
        []
      }
    }),
  )
  app.set_groups_hook(
    Some((_, _) => [
      { id: 3001, name: "v2.5 发版质检群", avatar: "", people: Some(16) },
    ]),
  )
  app.set_message_hook(
    Some((kind, target_id, text) => {
      sent_msgs.push((kind, target_id, text))
      (true, "")
    }),
  )
  app.set_badge_hook(Some((uid, cnt) => badge_updates.push((uid, cnt))))

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  defer srv.close()
  let base_url = "http://127.0.0.1:\{srv.addr.port()}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))
    run(app, base_url, sent_msgs, badge_updates)
  })
}

///|
fn build_multipart_file(
  boundary : String,
  filename : String,
  content_type : String,
  payload : Bytes,
) -> Bytes {
  let head = "--\{boundary}\r\n" +
    "Content-Disposition: form-data; name=\"file\"; filename=\"\{filename}\"\r\n" +
    "Content-Type: \{content_type}\r\n\r\n"
  let tail = "\r\n--\{boundary}--\r\n"
  let head_b = @utf8.encode(head)
  let tail_b = @utf8.encode(tail)
  let total = head_b.length() + payload.length() + tail_b.length()
  let out : Array[Byte] = Array::make(total, b'\x00')
  let mut pos = 0
  for i in 0..<head_b.length() {
    out[pos] = head_b[i]
    pos += 1
  }
  for i in 0..<payload.length() {
    out[pos] = payload[i]
    pos += 1
  }
  for i in 0..<tail_b.length() {
    out[pos] = tail_b[i]
    pos += 1
  }
  Bytes::from_array(out)
}

///|
async test "demo seed idempotency, WAL mode, and TEST_HUB_SKIP_SEED" {
  let tmp = @fs.tmpdir(prefix="test_hub_seed_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })

  // 1. skip_seed = true starts empty
  let db_empty = "\{tmp}/empty.db"
  let s_empty = @test_hub_server.Store::open(db_empty, skip_seed=true)
  assert_eq(s_empty.journal_mode().to_lower(), "wal")
  assert_eq(s_empty.count_all_cases(), 0)
  assert_eq(s_empty.count_all_plans(), 0)
  s_empty.close()

  // 2. skip_seed = false seeds 5 modules, 8 cases, 1 plan; re-opening is idempotent
  let db_seeded = "\{tmp}/seeded.db"
  let s1 = @test_hub_server.Store::open(db_seeded, skip_seed=false)
  assert_eq(s1.count_all_cases(), 8)
  assert_eq(s1.count_all_plans(), 1)
  assert_eq(s1.list_modules(@test_hub_server.DEMO_PROJECT_ID).length(), 5)
  s1.seed_if_empty()
  assert_eq(s1.count_all_cases(), 8)
  assert_eq(s1.count_all_plans(), 1)
  s1.close()

  let s2 = @test_hub_server.Store::open(db_seeded, skip_seed=false)
  assert_eq(s2.count_all_cases(), 8)
  assert_eq(s2.count_all_plans(), 1)
  s2.close()
}

///|
async test "authentication 401 boundary, health check, and static SPA security" {
  with_test_server((_app, base_url, _msgs, _badges) => {
    // Public health check
    let (hres, hbody) = @http.get("\{base_url}/api/health")
    assert_eq(hres.code, 200)
    let hobj = parse_obj(hbody.text())
    assert_eq(@test_hub_server.json_str(hobj, "status", ""), "ok")
    assert_eq(@test_hub_server.json_str(hobj, "engine", ""), "moonbit-native")

    // Missing or invalid token -> 401 on all internal endpoints
    let get_paths = [
      "/api/me",
      "/api/dootask/projects",
      "/api/modules?projectId=90001",
      "/api/cases?projectId=90001",
      "/api/plans",
      "/api/reports/summary",
      "/apps/test-hub/api/cases?projectId=90001",
    ]
    for path in get_paths {
      let (r_missing, _) = @http.get("\{base_url}\{path}")
      assert_eq(r_missing.code, 401)
      let (r_invalid, _) = @http.get(
        "\{base_url}\{path}",
        headers=bearer_headers("dta_invalid_token"),
      )
      assert_eq(r_invalid.code, 401)
    }

    let (r_exp_no_auth, _) = @http.post(
      "\{base_url}/api/exports",
      "{\"filename\":\"a.xlsx\",\"contentBase64\":\"UEsDBA==\"}",
      headers=json_headers(),
    )
    assert_eq(r_exp_no_auth.code, 401)

    // Static SPA serving & missing asset 404 & traversal protection
    let (spa_res, spa_body) = @http.get("\{base_url}/")
    assert_eq(spa_res.code, 200)
    assert_true(spa_body.text().contains("Test Hub SPA"))

    let (asset_res, _) = @http.get("\{base_url}/assets/app.js")
    assert_eq(asset_res.code, 200)

    // Pre-compressed .br / .gz negotiation
    let br_h : Map[@http.CaseInsensitiveString, String] = Map([])
    br_h[@http.CaseInsensitiveString("Accept-Encoding")] = "gzip, deflate, br"
    let (br_res, br_body) = @http.get(
      "\{base_url}/assets/precomp.js",
      headers=br_h,
    )
    assert_eq(br_res.code, 200)
    assert_eq(
      br_res.headers.get(@http.CaseInsensitiveString("Content-Encoding")),
      Some("br"),
    )
    assert_eq(
      br_res.headers.get(@http.CaseInsensitiveString("Vary")),
      Some("Accept-Encoding"),
    )
    assert_true(
      br_res.headers
        .get(@http.CaseInsensitiveString("Content-Type"))
        .unwrap_or("")
        .contains("javascript"),
    )
    assert_eq(br_body.text(), "FAKE_BROTLI_BYTES")

    let gz_h : Map[@http.CaseInsensitiveString, String] = Map([])
    gz_h[@http.CaseInsensitiveString("Accept-Encoding")] = "br;q=0, gzip;q=1"
    let (gz_res, gz_body) = @http.get(
      "\{base_url}/assets/precomp.js",
      headers=gz_h,
    )
    assert_eq(gz_res.code, 200)
    assert_eq(
      gz_res.headers.get(@http.CaseInsensitiveString("Content-Encoding")),
      Some("gzip"),
    )
    assert_eq(gz_body.text(), "FAKE_GZIP_BYTES")

    let (missing_asset, _) = @http.get("\{base_url}/assets/nonexistent.js")
    assert_eq(missing_asset.code, 404)

    let (trav_res, _) = @http.get("\{base_url}/assets/../../etc/passwd")
    assert_true(trav_res.code == 400 || trav_res.code == 403 || trav_res.code == 404)
  })
}

///|
async test "module tree CRUD, case CRUD, project isolation, duplicate, and batch operations" {
  with_test_server((_app, base_url, _msgs, _badges) => {
    let tok = "dta_valid_qa_token"

    // Verify seeded demo data via API
    let (demo_res, demo_body) = @http.get(
      "\{base_url}/api/cases?projectId=90001",
      headers=bearer_headers(tok),
    )
    assert_eq(demo_res.code, 200)
    let demo_obj = parse_obj(demo_body.text())
    assert_eq(@test_hub_server.json_int(demo_obj, "total", 0), 8)

    // Verify real + local projects merged
    let (proj_res, proj_body) = @http.get(
      "\{base_url}/api/dootask/projects",
      headers=bearer_headers(tok),
    )
    assert_eq(proj_res.code, 200)
    assert_true(proj_body.text().contains("电商交易核心系统"))
    assert_true(proj_body.text().contains("企业协作平台"))

    // Create root & sub module under project 501
    let (m1_res, m1_body) = @http.post(
      "\{base_url}/api/modules",
      "{\"projectId\":501,\"name\":\"下单引擎\"}",
      headers=json_headers(token=tok),
    )
    assert_eq(m1_res.code, 201)
    let m1_id = match parse_obj(m1_body.text()).get("module") {
      Some(Object(m)) => @test_hub_server.json_str(m, "id", "")
      _ => abort("missing module")
    }

    let (m2_res, m2_body) = @http.post(
      "\{base_url}/api/modules",
      "{\"projectId\":501,\"parentId\":\"\{m1_id}\",\"name\":\"库存预占\"}",
      headers=json_headers(token=tok),
    )
    assert_eq(m2_res.code, 201)
    let m2_id = match parse_obj(m2_body.text()).get("module") {
      Some(Object(m)) => @test_hub_server.json_str(m, "id", "")
      _ => abort("missing sub-module")
    }

    // Create case under sub-module
    let (c1_res, c1_body) = @http.post(
      "\{base_url}/api/cases",
      "{\"projectId\":501,\"moduleId\":\"\{m2_id}\",\"title\":\"高并发秒杀防超卖校验\",\"priority\":\"P0\",\"caseType\":\"performance\",\"steps\":[{\"action\":\"100并发扣减\",\"expected\":\"仅1个成功\"}],\"tags\":[\"秒杀\",\"高并发\"]}",
      headers=json_headers(token=tok),
    )
    assert_eq(c1_res.code, 201)
    let c1_obj = match parse_obj(c1_body.text()).get("testCase") {
      Some(Object(m)) => m
      _ => abort("missing testCase")
    }
    let c1_id = @test_hub_server.json_str(c1_obj, "id", "")
    assert_eq(@test_hub_server.json_str(c1_obj, "caseCode", ""), "TC-001")
    assert_eq(
      @test_hub_server.json_str(c1_obj, "modulePath", ""),
      "下单引擎 / 库存预占",
    )

    // Duplicate case -> TC-002
    let (dup_res, dup_body) = @http.post(
      "\{base_url}/api/cases/\{c1_id}/duplicate",
      "",
      headers=bearer_headers(tok),
    )
    assert_eq(dup_res.code, 201)
    let c2_obj = match parse_obj(dup_body.text()).get("testCase") {
      Some(Object(m)) => m
      _ => abort("missing duplicated testCase")
    }
    let c2_id = @test_hub_server.json_str(c2_obj, "id", "")
    assert_eq(@test_hub_server.json_str(c2_obj, "caseCode", ""), "TC-002")
    assert_true(@test_hub_server.json_str(c2_obj, "title", "").contains("副本"))

    // Batch update priority
    let (bp_res, bp_body) = @http.post(
      "\{base_url}/api/cases/batch",
      "{\"projectId\":501,\"ids\":[\"\{c1_id}\",\"\{c2_id}\"],\"action\":\"update_priority\",\"priority\":\"P2\"}",
      headers=json_headers(token=tok),
    )
    assert_eq(bp_res.code, 200)
    assert_eq(@test_hub_server.json_int(parse_obj(bp_body.text()), "affected", 0), 2)

    // Project 502 isolation
    let (p502_res, p502_body) = @http.get(
      "\{base_url}/api/cases?projectId=502",
      headers=bearer_headers(tok),
    )
    assert_eq(p502_res.code, 200)
    assert_eq(@test_hub_server.json_int(parse_obj(p502_body.text()), "total", -1), 0)

    // Delete sub-module -> cases move up to root module m1
    let (delm_res, _) = @http.request(
      "\{base_url}/api/modules/\{m2_id}",
      @http.Delete,
      bearer_headers(tok),
      "",
    )
    assert_eq(delm_res.code, 200)

    let (mods_res, mods_body) = @http.get(
      "\{base_url}/api/modules?projectId=501",
      headers=bearer_headers(tok),
    )
    assert_eq(mods_res.code, 200)
    let mods_items = match parse_obj(mods_body.text()).get("items") {
      Some(Array(arr)) => arr
      _ => abort("missing modules")
    }
    assert_eq(mods_items.length(), 1)
    match mods_items[0] {
      Object(m) => assert_eq(@test_hub_server.json_int(m, "caseCount", 0), 2)
      _ => abort("expected module object")
    }

    // Batch delete
    let (bd_res, bd_body) = @http.post(
      "\{base_url}/api/cases/batch",
      "{\"projectId\":501,\"ids\":[\"\{c1_id}\",\"\{c2_id}\"],\"action\":\"delete\"}",
      headers=json_headers(token=tok),
    )
    assert_eq(bd_res.code, 200)
    assert_eq(@test_hub_server.json_int(parse_obj(bd_body.text()), "affected", 0), 2)
  })
}

///|
async test "import security validation (XSS/SVG/HTML/fake xlsx) and bulk import commit" {
  with_test_server((_app, base_url, _msgs, _badges) => {
    let tok = "dta_valid_qa_token"
    let boundary = "----TestHubBoundary777"

    // 1. Reject .svg, .html, and fake .xlsx on /api/cases/import-preview
    let bad_uploads : Array[(String, String, String)] = [
      ("xss.svg", "image/svg+xml", "<svg onload=alert(1)></svg>"),
      ("evil.html", "text/html", "<html><script>alert(1)</script></html>"),
      (
        "fake.xlsx",
        "application/octet-stream",
        "<html>not a zip file</html>",
      ),
    ]
    for item in bad_uploads {
      let body_bytes = build_multipart_file(
        boundary,
        item.0,
        item.1,
        @utf8.encode(item.2),
      )
      let h = bearer_headers(tok)
      h[@http.CaseInsensitiveString("Content-Type")] = "multipart/form-data; boundary=\{boundary}"
      let (res, _) = @http.post(
        "\{base_url}/api/cases/import-preview",
        body_bytes,
        headers=h,
      )
      assert_eq(res.code, 400)
    }

    // 2. Accept valid CSV preview
    let csv_text = "所属模块,用例标题,优先级,用例类型,前置条件,操作步骤,预期结果,标签\r\n" +
      "用户认证 / 登录,验证码登录成功,P0,功能测试,通道正常,\"1. 输入手机号\n2. 输入验证码\",\"1. 收到短信\n2. 进入首页\",\"冒烟,登录\"\r\n"
    let csv_body = build_multipart_file(
      boundary,
      "cases.csv",
      "text/csv",
      @utf8.encode(csv_text),
    )
    let h_csv = bearer_headers(tok)
    h_csv[@http.CaseInsensitiveString("Content-Type")] = "multipart/form-data; boundary=\{boundary}"
    let (prev_res, prev_body) = @http.post(
      "\{base_url}/api/cases/import-preview",
      csv_body,
      headers=h_csv,
    )
    assert_eq(prev_res.code, 200)
    let prev_obj = match parse_obj(prev_body.text()).get("preview") {
      Some(Object(m)) => m
      _ => abort("missing preview")
    }
    assert_eq(@test_hub_server.json_int(prev_obj, "validRows", 0), 1)

    // 3. Reject XSS payload in /api/cases/import-commit
    let (xss_res, _) = @http.post(
      "\{base_url}/api/cases/import-commit",
      "{\"projectId\":502,\"rows\":[{\"title\":\"<script>alert(1)</script>\",\"priority\":\"P0\",\"caseType\":\"functional\"}]}",
      headers=json_headers(token=tok),
    )
    assert_eq(xss_res.code, 400)

    // 4. Commit valid rows -> auto-creates nested modules & cases
    let (commit_res, commit_body) = @http.post(
      "\{base_url}/api/cases/import-commit",
      "{\"projectId\":502,\"rows\":[{\"modulePath\":\"用户认证 / 登录\",\"title\":\"手机号验证码登录\",\"priority\":\"P0\",\"caseType\":\"functional\",\"steps\":[{\"action\":\"输入验证码\",\"expected\":\"登录成功\"}],\"tags\":[\"冒烟\"]},{\"modulePath\":\"订单支付\",\"title\":\"超时关闭订单\",\"priority\":\"P1\",\"caseType\":\"api\"}]}",
      headers=json_headers(token=tok),
    )
    assert_eq(commit_res.code, 201)
    assert_eq(
      @test_hub_server.json_int(parse_obj(commit_body.text()), "createdCount", 0),
      2,
    )

    let (list_res, list_body) = @http.get(
      "\{base_url}/api/cases?projectId=502",
      headers=bearer_headers(tok),
    )
    assert_eq(list_res.code, 200)
    assert_eq(@test_hub_server.json_int(parse_obj(list_body.text()), "total", 0), 2)
    assert_true(list_body.text().contains("用户认证 / 登录"))
  })
}

///|
async test "one-time download short link returns 200 on 1st GET and 404 on 2nd GET" {
  with_test_server((_app, base_url, _msgs, _badges) => {
    let tok = "dta_valid_qa_token"
    // Minimal PK\x03\x04 ZIP header encoded in base64: "UEsDBBQAAAAI"
    let fake_xlsx_b64 = "UEsDBBQAAAAI"

    let (exp_res, exp_body) = @http.post(
      "\{base_url}/api/exports",
      "{\"filename\":\"qa-report.xlsx\",\"contentBase64\":\"\{fake_xlsx_b64}\"}",
      headers=json_headers(token=tok),
    )
    assert_eq(exp_res.code, 200)
    let exp_obj = parse_obj(exp_body.text())
    let dl_url = @test_hub_server.json_str(exp_obj, "url", "")
    assert_true(dl_url.has_prefix("/apps/test-hub/api/downloads/"))
    let token = @test_hub_server.json_str(exp_obj, "token", "")

    // 1st GET -> 200 with exact PK bytes & spreadsheetml content-type
    let (dl1, dl1_data) = @http.get("\{base_url}/api/downloads/\{token}")
    assert_eq(dl1.code, 200)
    let dl1_bytes = dl1_data.binary()
    assert_eq(dl1_bytes[0], b'\x50') // 'P'
    assert_eq(dl1_bytes[1], b'\x4B') // 'K'

    // 2nd GET -> 404 (one-time consumption!)
    let (dl2, _) = @http.get("\{base_url}/api/downloads/\{token}")
    assert_eq(dl2.code, 404)

    // CSV export compatibility + one-time consumption
    let (csv_res, csv_body) = @http.post(
      "\{base_url}/api/cases/export?format=csv",
      "{\"projectId\":90001}",
      headers=json_headers(token=tok),
    )
    assert_eq(csv_res.code, 200)
    let csv_obj = parse_obj(csv_body.text())
    assert_eq(@test_hub_server.json_str(csv_obj, "format", ""), "csv")
    let csv_url = @test_hub_server.json_str(csv_obj, "url", "")
    assert_true(csv_url.has_prefix("/apps/test-hub/api/downloads/"))
    let csv_tok = csv_url[29:].to_owned() // after "/apps/test-hub/api/downloads/"
    let (cdl1, cdl1_body) = @http.get("\{base_url}/api/downloads/\{csv_tok}")
    assert_eq(cdl1.code, 200)
    assert_true(cdl1_body.text().contains("TC-001"))
    let (cdl2, _) = @http.get("\{base_url}/api/downloads/\{csv_tok}")
    assert_eq(cdl2.code, 404)
  })
}

///|
async test "plan immutable snapshot, execution status flow, P0 release gate, bug sync, public report, and bot card push" {
  with_test_server((_app, base_url, sent_msgs, badge_updates) => {
    let tok = "dta_valid_qa_token"

    // 1. Seeded demo plan has P0 failed -> verdict=block, releaseGate=blocked
    let (demo_plan_res, demo_plan_body) = @http.get(
      "\{base_url}/api/plans/plan_demo_v250",
      headers=bearer_headers(tok),
    )
    assert_eq(demo_plan_res.code, 200)
    let demo_stats = match parse_obj(demo_plan_body.text()).get("plan") {
      Some(Object(p)) =>
        match p.get("stats") {
          Some(Object(st)) => st
          _ => abort("missing stats")
        }
      _ => abort("missing plan")
    }
    assert_eq(@test_hub_server.json_int(demo_stats, "total", 0), 8)
    assert_eq(@test_hub_server.json_int(demo_stats, "passed", 0), 4)
    assert_eq(@test_hub_server.json_int(demo_stats, "failed", 0), 1)
    assert_eq(@test_hub_server.json_int(demo_stats, "blocked", 0), 1)
    assert_eq(@test_hub_server.json_int(demo_stats, "untested", 0), 2)
    assert_eq(@test_hub_server.json_int(demo_stats, "p0FailedCount", 0), 1)
    assert_eq(@test_hub_server.json_str(demo_stats, "verdict", ""), "block")
    assert_eq(@test_hub_server.json_str(demo_stats, "releaseGate", ""), "blocked")

    // 2. Create P0-only plan -> freezes 3 immutable case snapshots
    let (cp_res, cp_body) = @http.post(
      "\{base_url}/api/plans",
      "{\"projectId\":90001,\"projectName\":\"演示项目\",\"title\":\"v2.6.0 冒烟验证\",\"version\":\"v2.6.0\",\"selectionMode\":\"priorities\",\"priorities\":[\"P0\"]}",
      headers=json_headers(token=tok),
    )
    assert_eq(cp_res.code, 201)
    let created_plan = match parse_obj(cp_body.text()).get("plan") {
      Some(Object(p)) => p
      _ => abort("missing created plan")
    }
    let plan_id = @test_hub_server.json_str(created_plan, "id", "")
    let items = match created_plan.get("items") {
      Some(Array(arr)) => arr
      _ => abort("missing items")
    }
    assert_eq(items.length(), 3)

    let first_item = match items[0] {
      Object(m) => m
      _ => abort("expected item object")
    }
    let first_item_id = @test_hub_server.json_str(first_item, "id", "")
    let first_src_id = @test_hub_server.json_str(first_item, "sourceCaseId", "")
    let orig_title = @test_hub_server.json_str(first_item, "title", "")

    // 3. Mutate source case title -> verify frozen plan snapshot is unaffected
    let (upd_case_res, _) = @http.request(
      "\{base_url}/api/cases/\{first_src_id}",
      @http.Patch,
      json_headers(token=tok),
      "{\"title\":\"【已修改的新标题】不应污染历史轮次\"}",
    )
    assert_eq(upd_case_res.code, 200)

    let (re_plan_res, re_plan_body) = @http.get(
      "\{base_url}/api/plans/\{plan_id}",
      headers=bearer_headers(tok),
    )
    assert_eq(re_plan_res.code, 200)
    let re_items = match parse_obj(re_plan_body.text()).get("plan") {
      Some(Object(p)) =>
        match p.get("items") {
          Some(Array(arr)) => arr
          _ => abort("missing recheck items")
        }
      _ => abort("missing recheck plan")
    }
    let mut found_snap_title = ""
    for it in re_items {
      if it is Object(m) && @test_hub_server.json_str(m, "id", "") == first_item_id {
        found_snap_title = @test_hub_server.json_str(m, "title", "")
      }
    }
    assert_eq(found_snap_title, orig_title)

    // 4. Mark 1st P0 item failed with linked bug -> block; then mark all passed -> ready/pass
    let (fail_res, fail_body) = @http.request(
      "\{base_url}/api/plans/\{plan_id}/items/\{first_item_id}",
      @http.Patch,
      json_headers(token=tok),
      "{\"status\":\"fail\",\"actualResult\":\"登录超时\",\"linkedBugs\":[{\"taskId\":9010,\"title\":\"[Bug] 登录超时\",\"completed\":false}]}",
    )
    assert_eq(fail_res.code, 200)
    let fail_stats = match parse_obj(fail_body.text()).get("plan") {
      Some(Object(p)) =>
        match p.get("stats") {
          Some(Object(st)) => st
          _ => abort("missing stats")
        }
      _ => abort("missing plan")
    }
    assert_eq(@test_hub_server.json_str(fail_stats, "verdict", ""), "block")
    assert_eq(@test_hub_server.json_int(fail_stats, "linkedBugCount", 0), 1)

    for it in items {
      if it is Object(m) {
        let iid = @test_hub_server.json_str(m, "id", "")
        let (pr, _) = @http.request(
          "\{base_url}/api/plans/\{plan_id}/items/\{iid}",
          @http.Patch,
          json_headers(token=tok),
          "{\"status\":\"pass\",\"actualResult\":\"复测通过\"}",
        )
        assert_eq(pr.code, 200)
      }
    }

    let (ready_res, ready_body) = @http.get(
      "\{base_url}/api/plans/\{plan_id}",
      headers=bearer_headers(tok),
    )
    assert_eq(ready_res.code, 200)
    let ready_stats = match parse_obj(ready_body.text()).get("plan") {
      Some(Object(p)) =>
        match p.get("stats") {
          Some(Object(st)) => st
          _ => abort("missing ready stats")
        }
      _ => abort("missing ready plan")
    }
    assert_eq(@test_hub_server.json_str(ready_stats, "verdict", ""), "pass")
    assert_eq(@test_hub_server.json_str(ready_stats, "releaseGate", ""), "ready")

    // 5. Sync bugs on demo plan -> #8801 becomes completed=true
    let (sync_res, sync_body) = @http.post(
      "\{base_url}/api/plans/plan_demo_v250/sync-bugs",
      "",
      headers=bearer_headers(tok),
    )
    assert_eq(sync_res.code, 200)
    assert_eq(
      @test_hub_server.json_int(parse_obj(sync_body.text()), "syncedCount", 0),
      1,
    )
    assert_true(sync_body.text().contains("\"completed\":true"))

    // 6. Toggle public share -> sanitized report accessible without auth, 404 once disabled
    let (sh_res, sh_body) = @http.post(
      "\{base_url}/api/plans/plan_demo_v250/share",
      "{\"enabled\":true}",
      headers=json_headers(token=tok),
    )
    assert_eq(sh_res.code, 200)
    let pub_token = match parse_obj(sh_body.text()).get("plan") {
      Some(Object(p)) => @test_hub_server.json_str(p, "publicToken", "")
      _ => abort("missing plan")
    }
    assert_true(pub_token.length() >= 16)

    let (pub_res, pub_body) = @http.get(
      "\{base_url}/api/public/reports/\{pub_token}",
    )
    assert_eq(pub_res.code, 200)
    let pub_rep = match parse_obj(pub_body.text()).get("report") {
      Some(Object(r)) => r
      _ => abort("missing report")
    }
    assert_eq(@test_hub_server.json_str(pub_rep, "version", ""), "v2.5.0")
    assert_true(!pub_rep.contains("ownerId"))
    assert_true(!pub_rep.contains("ownerName"))
    assert_true(!pub_rep.contains("items"))

    let (unsh_res, _) = @http.post(
      "\{base_url}/api/plans/plan_demo_v250/share",
      "{\"enabled\":false}",
      headers=json_headers(token=tok),
    )
    assert_eq(unsh_res.code, 200)
    let (pub_closed, _) = @http.get(
      "\{base_url}/api/public/reports/\{pub_token}",
    )
    assert_eq(pub_closed.code, 404)

    // 7. Quality report summary
    let (rep_res, rep_body) = @http.get(
      "\{base_url}/api/reports/summary?projectId=90001&planId=plan_demo_v250",
      headers=bearer_headers(tok),
    )
    assert_eq(rep_res.code, 200)
    assert_true(rep_body.text().contains("moduleHealth"))
    assert_true(rep_body.text().contains("TC-003"))

    // 8. Push bot report card with `.open-micro-app` deep link
    let (not_res, not_body) = @http.post(
      "\{base_url}/api/plans/plan_demo_v250/notify",
      "{\"dialogIds\":[3001],\"userIds\":[101],\"note\":\"请优先跟进 P0 缺陷\"}",
      headers=json_headers(token=tok),
    )
    assert_eq(not_res.code, 200)
    let not_obj = parse_obj(not_body.text())
    assert_true(@test_hub_server.json_bool(not_obj, "ok", false))
    assert_eq(@test_hub_server.json_int(not_obj, "sentGroups", 0), 1)
    assert_eq(@test_hub_server.json_int(not_obj, "sentUsers", 0), 1)
    let md = @test_hub_server.json_str(not_obj, "markdown", "")
    assert_true(md.contains("class=\"open-micro-app\""))
    assert_true(md.contains("data-app-id=\"test-hub\""))
    assert_true(md.contains("plan_demo_v250"))
    assert_eq(sent_msgs.length(), 2)
    assert_true(badge_updates.length() > 0)
  })
}

///|
test "domain quality gate rules, case code formatting, and XSS detection" {
  assert_eq(@test_hub_server.format_case_code(1), "TC-001")
  assert_eq(@test_hub_server.format_case_code(42), "TC-042")
  assert_eq(@test_hub_server.format_case_code(128), "TC-128")
  assert_eq(@test_hub_server.parse_case_code_seq("TC-019"), 19)

  assert_true(@test_hub_server.contains_dangerous_markup("<script>alert(1)</script>"))
  assert_true(@test_hub_server.contains_dangerous_markup("<svg onload=x>"))
  assert_true(@test_hub_server.contains_dangerous_markup("javascript:void(0)"))
  assert_true(!@test_hub_server.contains_dangerous_markup("正常测试标题：P0 支付对账校验"))

  // Empty plan -> risk / blocked
  let empty_stats = @test_hub_server.compute_plan_stats([])
  assert_eq(empty_stats.verdict, "risk")
  assert_eq(empty_stats.release_gate, "blocked")

  // P0 blocked -> block / blocked
  let p0_blocked_item : @test_hub_server.TestPlanItem = {
    id: "i1",
    plan_id: "p1",
    source_case_id: None,
    case_code: "TC-001",
    title: "P0 阻塞",
    module_name: "核心",
    module_path: "核心",
    priority: "P0",
    case_type: "api",
    preconditions: "",
    steps: [],
    tags: [],
    status: "blocked",
    actual_result: "",
    step_results: [],
    linked_bugs: [],
    executed_by: None,
    executed_by_name: "",
    executed_at: None,
    sort_order: 1,
    updated_at: "",
  }
  let p0_blocked_stats = @test_hub_server.compute_plan_stats([p0_blocked_item])
  assert_eq(p0_blocked_stats.p0_blocked_count, 1)
  assert_eq(p0_blocked_stats.verdict, "block")
  assert_eq(p0_blocked_stats.release_gate, "blocked")
}

///|
async test "module rename, circular hierarchy rejection, plan update/delete, and CSV report export" {
  with_test_server((_app, base_url, _msgs, _badges) => {
    let tok = "dta_valid_qa_token"

    // Rename & circular parent guard
    let (r1, b1) = @http.post(
      "\{base_url}/api/modules",
      "{\"projectId\":601,\"name\":\"根模块\"}",
      headers=json_headers(token=tok),
    )
    assert_eq(r1.code, 201)
    let root_id = match parse_obj(b1.text()).get("module") {
      Some(Object(m)) => @test_hub_server.json_str(m, "id", "")
      _ => abort("missing root mod")
    }
    let (r2, b2) = @http.post(
      "\{base_url}/api/modules",
      "{\"projectId\":601,\"parentId\":\"\{root_id}\",\"name\":\"子模块\"}",
      headers=json_headers(token=tok),
    )
    assert_eq(r2.code, 201)
    let child_id = match parse_obj(b2.text()).get("module") {
      Some(Object(m)) => @test_hub_server.json_str(m, "id", "")
      _ => abort("missing child mod")
    }
    // Moving root under its own child must return 400
    let (cyc_res, _) = @http.request(
      "\{base_url}/api/modules/\{root_id}",
      @http.Patch,
      json_headers(token=tok),
      "{\"parentId\":\"\{child_id}\"}",
    )
    assert_eq(cyc_res.code, 400)

    // Rename works
    let (ren_res, ren_body) = @http.request(
      "\{base_url}/api/modules/\{root_id}",
      @http.Patch,
      json_headers(token=tok),
      "{\"name\":\"新根模块\"}",
    )
    assert_eq(ren_res.code, 200)
    assert_true(ren_body.text().contains("新根模块"))

    // CSV report export on demo plan + one-time link
    let (rep_csv_res, rep_csv_body) = @http.post(
      "\{base_url}/api/plans/plan_demo_v250/export?format=csv",
      "{\"format\":\"csv\"}",
      headers=json_headers(token=tok),
    )
    assert_eq(rep_csv_res.code, 200)
    let rep_url = @test_hub_server.json_str(parse_obj(rep_csv_body.text()), "url", "")
    assert_true(rep_url.has_prefix("/apps/test-hub/api/downloads/"))
    let rep_tok = rep_url[29:].to_owned()
    let (dl1, dl1_body) = @http.get("\{base_url}/api/downloads/\{rep_tok}")
    assert_eq(dl1.code, 200)
    assert_true(dl1_body.text().contains("v2.5.0"))
    let (dl2, _) = @http.get("\{base_url}/api/downloads/\{rep_tok}")
    assert_eq(dl2.code, 404)

    // Update & delete plan
    let (up_res, up_body) = @http.request(
      "\{base_url}/api/plans/plan_demo_v250",
      @http.Patch,
      json_headers(token=tok),
      "{\"status\":\"completed\"}",
    )
    assert_eq(up_res.code, 200)
    assert_true(up_body.text().contains("\"status\":\"completed\""))

    let (dp_res, _) = @http.request(
      "\{base_url}/api/plans/plan_demo_v250",
      @http.Delete,
      bearer_headers(tok),
      "",
    )
    assert_eq(dp_res.code, 200)
    let (gp_after, _) = @http.get(
      "\{base_url}/api/plans/plan_demo_v250",
      headers=bearer_headers(tok),
    )
    assert_eq(gp_after.code, 404)
  })
}

///|
fn is_valid_search_tone(tone : String) -> Bool {
  tone == "success" ||
  tone == "danger" ||
  tone == "warning" ||
  tone == "info" ||
  tone == "muted"
}

///|
fn assert_valid_search_entries(entries : Array[Json]) -> Unit raise {
  for entry in entries {
    let m = match entry {
      Object(obj) => obj
      _ => abort("expected entry object")
    }
    assert_true(@test_hub_server.json_str(m, "id", "") != "")
    assert_true(@test_hub_server.json_str(m, "title", "") != "")
    assert_true(m.contains("desc"))
    assert_true(m.contains("activity"))
    assert_true(m.contains("icon"))
    match m.get("tags") {
      Some(Array(tags)) => {
        assert_true(tags.length() <= 3)
        for tag in tags {
          let tm = match tag {
            Object(obj) => obj
            _ => abort("expected tag object")
          }
          assert_true(@test_hub_server.json_str(tm, "name", "") != "")
          let tone = @test_hub_server.json_str(tm, "tone", "")
          assert_true(is_valid_search_tone(tone))
        }
      }
      _ => abort("missing tags array")
    }
    match m.get("open") {
      Some(Object(open_obj)) => {
        assert_eq(@test_hub_server.json_str(open_obj, "key", ""), "home")
        match open_obj.get("query") {
          Some(Object(qobj)) =>
            for _, v in qobj {
              let is_flat = match v {
                String(_) | Number(_, ..) | True | False => true
                _ => false
              }
              assert_true(is_flat)
            }
          _ => abort("missing open.query object")
        }
      }
      _ => abort("missing open object")
    }
  }
}

///|
async test "unified search: auth 401, empty term, entities, pagination, bilingual tags, and visibility scope" {
  with_test_server((app, base_url, _msgs, _badges) => {
    let admin_tok = "dta_valid_qa_token"
    let member_tok = "dta_member_501_token"

    // Configure two users: admin (101) and non-admin member of project 501 only (202)
    app.set_auth_hook(
      Some(tok => {
        if tok == admin_tok {
          Some(test_qa_user())
        } else if tok == member_tok {
          Some({
            userid: 202,
            nickname: "普通测试员",
            email: "member@company.com",
            avatar: "",
            is_admin: false,
            token: member_tok,
          })
        } else {
          None
        }
      }),
    )
    app.set_projects_hook(
      Some(tok => {
        if tok == member_tok {
          [{ id: 501, name: "电商交易核心系统", desc: "", is_demo: false }]
        } else {
          [
            { id: 501, name: "电商交易核心系统", desc: "", is_demo: false },
            { id: 502, name: "企业开放平台 API", desc: "", is_demo: false },
          ]
        }
      }),
    )

    // 1. Unauthenticated / invalid token -> 401
    let (r_unauth, _) = @http.get("\{base_url}/api/unified-search?term=TC-001")
    assert_eq(r_unauth.code, 401)
    let (r_bad_tok, _) = @http.get(
      "\{base_url}/apps/test-hub/api/unified-search?term=TC-001",
      headers=bearer_headers("dta_bad_token"),
    )
    assert_eq(r_bad_tok.code, 401)

    // 2. Empty term returns empty entries, isPaginated=false, cursor=null
    let (r_empty, b_empty) = @http.get(
      "\{base_url}/api/unified-search?term=%20%20",
      headers=bearer_headers(admin_tok),
    )
    assert_eq(r_empty.code, 200)
    let empty_obj = parse_obj(b_empty.text())
    match empty_obj.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("missing entries")
    }
    assert_eq(@test_hub_server.json_bool(empty_obj, "isPaginated", true), false)
    assert_true(empty_obj.get("cursor") is Some(Null))

    // 3. Case-insensitive hits across case code, test plan version, preconditions/steps, linked bug, and `q` fallback
    let (r_case, b_case) = @http.get(
      "\{base_url}/api/unified-search?q=tc-003",
      headers=bearer_headers(admin_tok),
    )
    assert_eq(r_case.code, 200)
    let case_entries = match parse_obj(b_case.text()).get("entries") {
      Some(Array(arr)) => arr
      _ => abort("missing entries")
    }
    assert_true(case_entries.length() >= 2) // TC-003 test case + failed plan check item
    assert_valid_search_entries(case_entries)
    assert_true(b_case.text().contains("case:tc_demo_003"))
    assert_true(b_case.text().contains("item:pit_demo_003"))

    // Match linked bug ID -> hits plan execution check item with planId & itemId
    let (r_bug, b_bug) = @http.get(
      "\{base_url}/api/unified-search?term=8801",
      headers=bearer_headers(admin_tok),
    )
    assert_eq(r_bug.code, 200)
    assert_true(b_bug.text().contains("item:pit_demo_003"))
    assert_true(b_bug.text().contains("plan_demo_v250"))

    // Match test plan by version + English Accept-Language tags
    let en_h = bearer_headers(admin_tok)
    en_h[@http.CaseInsensitiveString("Accept-Language")] = "en-US,en;q=0.9"
    let (r_en, b_en) = @http.get(
      "\{base_url}/api/unified-search?term=v2.5.0",
      headers=en_h,
    )
    assert_eq(r_en.code, 200)
    let en_entries = match parse_obj(b_en.text()).get("entries") {
      Some(Array(arr)) => arr
      _ => abort("missing en entries")
    }
    assert_true(en_entries.length() >= 1)
    assert_valid_search_entries(en_entries)
    assert_true(b_en.text().contains("plan:plan_demo_v250"))
    assert_true(b_en.text().contains("Test Plan"))
    assert_true(b_en.text().contains("Blocked"))

    // Chinese Accept-Language tags
    let zh_h = bearer_headers(admin_tok)
    zh_h[@http.CaseInsensitiveString("Accept-Language")] = "zh-CN,zh;q=0.9"
    let (r_zh, b_zh) = @http.get(
      "\{base_url}/api/unified-search?term=v2.5.0",
      headers=zh_h,
    )
    assert_eq(r_zh.code, 200)
    assert_true(b_zh.text().contains("测试计划"))
    assert_true(b_zh.text().contains("禁止发版"))

    // 4. Cursor pagination (term="TC-" matches all 8 cases + failed/blocked items)
    let (p1_res, p1_body) = @http.get(
      "\{base_url}/api/unified-search?term=TC-&limit=3&cursor=0",
      headers=bearer_headers(admin_tok),
    )
    assert_eq(p1_res.code, 200)
    let p1_obj = parse_obj(p1_body.text())
    let p1_entries = match p1_obj.get("entries") {
      Some(Array(arr)) => arr
      _ => abort("missing p1 entries")
    }
    assert_eq(p1_entries.length(), 3)
    assert_valid_search_entries(p1_entries)
    assert_eq(@test_hub_server.json_bool(p1_obj, "isPaginated", false), true)
    assert_eq(@test_hub_server.json_str(p1_obj, "cursor", ""), "3")

    let (p2_res, p2_body) = @http.get(
      "\{base_url}/api/unified-search?term=TC-&limit=3&cursor=3",
      headers=bearer_headers(admin_tok),
    )
    assert_eq(p2_res.code, 200)
    let p2_obj = parse_obj(p2_body.text())
    let p2_entries = match p2_obj.get("entries") {
      Some(Array(arr)) => arr
      _ => abort("missing p2 entries")
    }
    assert_eq(p2_entries.length(), 3)
    assert_valid_search_entries(p2_entries)
    // Verify no overlapping IDs between page 1 and page 2
    let p1_first_id = match p1_entries[0] {
      Object(m) => @test_hub_server.json_str(m, "id", "")
      _ => ""
    }
    for e in p2_entries {
      if e is Object(m) {
        assert_true(@test_hub_server.json_str(m, "id", "") != p1_first_id)
      }
    }

    // Beyond end cursor -> empty page, isPaginated=false, cursor=null
    let (p_end_res, p_end_body) = @http.get(
      "\{base_url}/api/unified-search?term=TC-&limit=10&cursor=999",
      headers=bearer_headers(admin_tok),
    )
    assert_eq(p_end_res.code, 200)
    let p_end_obj = parse_obj(p_end_body.text())
    assert_eq(@test_hub_server.json_bool(p_end_obj, "isPaginated", true), false)
    assert_true(p_end_obj.get("cursor") is Some(Null))

    // 5. Permission visibility filtering across projects
    let (c501_res, _) = @http.post(
      "\{base_url}/api/cases",
      "{\"projectId\":501,\"title\":\"ScopedAlpha 501 可见用例\",\"priority\":\"P1\",\"caseType\":\"functional\",\"preconditions\":\"ScopedPrecond501\"}",
      headers=json_headers(token=admin_tok),
    )
    assert_eq(c501_res.code, 201)

    let (c502_res, _) = @http.post(
      "\{base_url}/api/cases",
      "{\"projectId\":502,\"title\":\"ScopedAlpha 502 私有项目用例\",\"priority\":\"P0\",\"caseType\":\"security\",\"preconditions\":\"ScopedSecret502\"}",
      headers=json_headers(token=admin_tok),
    )
    assert_eq(c502_res.code, 201)

    let (pl502_res, _) = @http.post(
      "\{base_url}/api/plans",
      "{\"projectId\":502,\"projectName\":\"企业开放平台 API\",\"title\":\"ScopedAlpha 502 秘密发版计划\",\"version\":\"v9.9.9\",\"selectionMode\":\"all\"}",
      headers=json_headers(token=admin_tok),
    )
    assert_eq(pl502_res.code, 201)

    // Admin sees both 501 and 502
    let (adm_res, adm_body) = @http.get(
      "\{base_url}/api/unified-search?term=ScopedAlpha&limit=20",
      headers=bearer_headers(admin_tok),
    )
    assert_eq(adm_res.code, 200)
    assert_true(adm_body.text().contains("ScopedAlpha 501"))
    assert_true(adm_body.text().contains("ScopedAlpha 502 私有项目用例"))
    assert_true(adm_body.text().contains("ScopedAlpha 502 秘密发版计划"))

    // Non-admin member of 501 sees 501, NOT 502
    let (mem_res, mem_body) = @http.get(
      "\{base_url}/api/unified-search?term=ScopedAlpha&limit=20",
      headers=bearer_headers(member_tok),
    )
    assert_eq(mem_res.code, 200)
    assert_true(mem_body.text().contains("ScopedAlpha 501"))
    assert_true(!mem_body.text().contains("ScopedAlpha 502"))
  })
}
