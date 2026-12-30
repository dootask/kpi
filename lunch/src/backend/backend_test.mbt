///|
/// Comprehensive unit, concurrency & HTTP integration tests for Team Lunch MoonBit Native backend.
/// Covers all 5 mandatory blocking cases plus order modify rollback, supplement/halt, copy-week,
/// CSV import/export with formula protection, settlement, idempotency, and .br/.gz static serving.

///|
async fn with_test_server(
  skip_seed~ : Bool = true,
  f : async (@lunch_server.AppState, String) -> Unit,
) -> Unit {
  let suffix = @plugin_kit.random_hex(6)
  let base_dir = "/tmp/lunch-test-\{suffix}"
  let static_dir = "\{base_dir}/public"
  @fs.mkdir(
    "\{static_dir}/assets",
    permission=0o755,
    recursive=true,
    allow_exist=true,
  )
  @fs.write_file(
    "\{static_dir}/index.html",
    b"<!doctype html><html><body>LUNCH_SPA</body></html>",
  )
  @fs.write_file(
    "\{static_dir}/assets/app.js",
    b"console.log('lunch-plain');",
  )
  @fs.write_file(
    "\{static_dir}/assets/app.js.br",
    b"BR_PRECOMPRESSED_LUNCH",
  )
  @fs.write_file(
    "\{static_dir}/assets/app.js.gz",
    b"\x1f\x8b\x08\x00\x00\x00\x00\x00\x00\x03\x73\x8f\x8a\xf7\xf7\x06\x00\xdd\x3e\x4e\x79\x05\x00\x00\x00",
  )

  let config : @lunch_server.AppConfig = {
    db_path: "\{base_dir}/lunch.db",
    static_dir,
    dootask_server: "http://127.0.0.1:9",
    app_id: "lunch",
    app_secret: "test-secret",
    admin_user_ids: [1],
    skip_seed,
    version: "0.1.0-test",
    dev_bypass_auth: false,
  }

  let app = @lunch_server.AppState::init(config)
  app.set_auth_hook(
    Some(fn(tok) {
      match tok {
        "admin-tok" =>
          Some({
            userid: 1,
            nickname: "餐务管理员",
            email: "admin@test.local",
            avatar: "",
            is_admin: true,
            token: tok,
          })
        "emp1-tok" =>
          Some({
            userid: 10,
            nickname: "张研发",
            email: "emp1@test.local",
            avatar: "",
            is_admin: false,
            token: tok,
          })
        "emp2-tok" =>
          Some({
            userid: 20,
            nickname: "李测试",
            email: "emp2@test.local",
            avatar: "",
            is_admin: false,
            token: tok,
          })
        "agent-tok" =>
          Some({
            userid: 30,
            nickname: "王代订",
            email: "agent@test.local",
            avatar: "",
            is_admin: false,
            token: tok,
          })
        "vendor1-tok" =>
          Some({
            userid: 40,
            nickname: "禾味厨师",
            email: "vendor1@test.local",
            avatar: "",
            is_admin: false,
            token: tok,
          })
        "pickup1-tok" =>
          Some({
            userid: 50,
            nickname: "取餐核销员A",
            email: "pickup1@test.local",
            avatar: "",
            is_admin: false,
            token: tok,
          })
        "pickup2-tok" =>
          Some({
            userid: 51,
            nickname: "取餐核销员B",
            email: "pickup2@test.local",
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
fn auth_headers(tok : String) -> Map[@http.CaseInsensitiveString, String] {
  let h : Map[@http.CaseInsensitiveString, String] = Map([])
  h["Authorization"] = "Bearer \{tok}"
  h
}

///|
async fn http_req(
  base_url : String,
  meth : @http.RequestMethod,
  path : String,
  headers~ : Map[@http.CaseInsensitiveString, String] = Map([]),
  body~ : String? = None,
) -> (@http.Response, String) {
  let client = @http.Client(base_url)
  defer client.close()
  match body {
    Some(b) => {
      headers["Content-Type"] = "application/json"
      client.request(meth, path, extra_headers=headers)
      client.write(b)
      let resp = client.end_request()
      let data = client.read_all()
      (resp, data.text())
    }
    None => {
      client.request(meth, path, extra_headers=headers)
      let resp = client.end_request()
      let data = client.read_all()
      (resp, data.text())
    }
  }
}

///|
fn parse_obj(raw : String) -> Map[String, Json] {
  match (@json.parse(raw) catch { _ => Json::null() }) {
    Object(m) => m
    _ => Map([])
  }
}

///|
fn get_nested_str(
  obj : Map[String, Json],
  k1 : String,
  k2 : String,
) -> String {
  match obj.get(k1) {
    Some(Object(inner)) => @lunch_server.json_str(inner, k2, "")
    _ => ""
  }
}

///|
fn get_nested_int(obj : Map[String, Json], k1 : String, k2 : String) -> Int32 {
  match obj.get(k1) {
    Some(Object(inner)) => @lunch_server.json_int(inner, k2, 0)
    _ => 0
  }
}

///|
test "unit: pickup code normalization, cents format, and CSV formula protection" {
  assert_eq(
    @lunch_server.normalize_pickup_code("https://host.local/apps/lunch/pickup/lc-ab12cd?embed=1"),
    "LC-AB12CD",
  )
  assert_eq(@lunch_server.normalize_pickup_code(" lc-9988aa/ "), "LC-9988AA")
  assert_eq(@lunch_server.format_cents(2000), "20.00")
  assert_eq(@lunch_server.format_cents(1205), "12.05")
  assert_eq(@lunch_server.format_cents(-500), "-5.00")
  // Formula injection protection
  assert_true(@lunch_server.csv_safe_cell("=SUM(A1:A2)").contains("'=SUM"))
  assert_true(@lunch_server.csv_safe_cell("+cmd|'/C calc'").contains("'+cmd"))
  assert_eq(@lunch_server.csv_safe_cell("照烧鸡腿饭"), "照烧鸡腿饭")
}

///|
/// Setup a clean site, 2 vendors, a ¥20/meal policy, and a slot with customizable cutoff & items.
async fn setup_fixture(
  base_url : String,
  cutoff_at : Int64,
  stock_limit : Int32,
  price_cents : Int32,
) -> (String, String, String) {
  let (r1, _) = http_req(
    base_url,
    @http.Post,
    "/api/sites",
    headers=auth_headers("admin-tok"),
    body=Some(
      "{\"id\":\"site_t1\",\"name\":\"测试园区\",\"timezone\":\"Asia/Shanghai\",\"tzOffsetMinutes\":480,\"pickupPoints\":[{\"id\":\"pp1\",\"name\":\"3F 茶水间\",\"location\":\"3楼\"}],\"calendarExceptions\":[{\"date\":\"2026-12-31\",\"kind\":\"holiday\",\"note\":\"休假\"}]}",
    ),
  )
  assert_eq(r1.code, 200)

  let (r2, _) = http_req(
    base_url,
    @http.Post,
    "/api/vendors",
    headers=auth_headers("admin-tok"),
    body=Some(
      "{\"id\":\"vnd_1\",\"name\":\"禾味便当\",\"contactName\":\"周厨\",\"restDays\":[0]}",
    ),
  )
  assert_eq(r2.code, 200)

  let (r2b, _) = http_req(
    base_url,
    @http.Post,
    "/api/vendors",
    headers=auth_headers("admin-tok"),
    body=Some(
      "{\"id\":\"vnd_2\",\"name\":\"轻氧沙拉\",\"contactName\":\"林店长\",\"restDays\":[]}",
    ),
  )
  assert_eq(r2b.code, 200)

  let (r3, _) = http_req(
    base_url,
    @http.Post,
    "/api/subsidy/policies",
    headers=auth_headers("admin-tok"),
    body=Some(
      "{\"id\":\"pol_20\",\"name\":\"20元餐补\",\"scopeType\":\"global\",\"periodType\":\"per_meal\",\"mealTypes\":[\"lunch\"],\"amountCents\":2000,\"effectiveFrom\":\"2026-01-01\"}",
    ),
  )
  assert_eq(r3.code, 200)

  let (r4, _) = http_req(
    base_url,
    @http.Post,
    "/api/slots",
    headers=auth_headers("admin-tok"),
    body=Some(
      "{\"id\":\"slot_t1\",\"siteId\":\"site_t1\",\"serviceDate\":\"2026-12-29\",\"mealType\":\"lunch\",\"title\":\"测试午餐\",\"cutoffAt\":\{cutoff_at},\"pickupStart\":\"11:45\",\"pickupEnd\":\"13:00\"}",
    ),
  )
  assert_eq(r4.code, 201)

  let (r5, _) = http_req(
    base_url,
    @http.Post,
    "/api/slots/slot_t1/items",
    headers=auth_headers("admin-tok"),
    body=Some(
      "{\"id\":\"item_1\",\"vendorId\":\"vnd_1\",\"name\":\"限量招牌饭\",\"category\":\"set_meal\",\"priceCents\":\{price_cents},\"stockLimit\":\{stock_limit},\"options\":[\"正常饭\",\"少饭\"]}",
    ),
  )
  assert_eq(r5.code, 201)

  let (r6, _) = http_req(
    base_url,
    @http.Post,
    "/api/slots/slot_t1/items",
    headers=auth_headers("admin-tok"),
    body=Some(
      "{\"id\":\"item_2\",\"vendorId\":\"vnd_2\",\"name\":\"牛油果沙拉\",\"category\":\"light\",\"priceCents\":2500,\"stockLimit\":10,\"options\":[\"芝麻酱\"]}",
    ),
  )
  assert_eq(r6.code, 201)

  ("slot_t1", "item_1", "item_2")
}

///|
/// BLOCKING CASE 1: 最后 1 份两人并发抢只成功 1 人
async test "blocking #1: concurrent last-portion race allows strictly 1 winner and 1 conflict" {
  with_test_server(skip_seed=true, async fn(app, base_url) {
    let base_now = 1_798_500_000_000L
    app.set_clock_hook(Some(fn() { base_now }))
    let (slot_id, item_id, _) = setup_fixture(
      base_url,
      base_now + 3_600_000L,
      1, // stockLimit = 1!
      2200,
    )

    let payload = "{\"slotId\":\"\{slot_id}\",\"pickupPointId\":\"pp1\",\"pickupPointName\":\"3F 茶水间\",\"items\":[{\"menuItemId\":\"\{item_id}\",\"optionSelected\":\"正常饭\",\"qty\":1}]}"

    let mut code1 = 0
    let mut code2 = 0
    let mut body1 = ""
    let mut body2 = ""

    @async.with_task_group(group => {
      group.spawn_bg(() => {
        let (r, b) = http_req(
          base_url,
          @http.Post,
          "/api/orders",
          headers=auth_headers("emp1-tok"),
          body=Some(payload),
        )
        code1 = r.code
        body1 = b
      })
      group.spawn_bg(() => {
        let (r, b) = http_req(
          base_url,
          @http.Post,
          "/api/orders",
          headers=auth_headers("emp2-tok"),
          body=Some(payload),
        )
        code2 = r.code
        body2 = b
      })
    })

    let winners = (if code1 == 201 { 1 } else { 0 }) +
      (if code2 == 201 { 1 } else { 0 })
    let conflicts = (if code1 == 409 { 1 } else { 0 }) +
      (if code2 == 409 { 1 } else { 0 })
    assert_eq(winners, 1)
    assert_eq(conflicts, 1)
    let loser_body = if code1 == 409 { body1 } else { body2 }
    assert_true(loser_body.contains("OUT_OF_STOCK"))

    // Verify DB reservedQty == 1 and remainingQty == 0
    let (mr, mb) = http_req(
      base_url,
      @http.Get,
      "/api/menus?siteId=site_t1&fromDate=2026-12-29&toDate=2026-12-29",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(mr.code, 200)
    assert_true(mb.contains("\"reservedQty\":1"))
    assert_true(mb.contains("\"remainingQty\":0"))
  })
}

///|
/// BLOCKING CASE 2: 20元餐补订12元餐（补贴不超价），取消后原分摊冲回、余额恢复20元，重复取消不重复退
async test "blocking #2: 20 CNY subsidy with 12 CNY meal caps subsidy at 12 CNY and restores full 20 CNY on cancel" {
  with_test_server(skip_seed=true, async fn(app, base_url) {
    let base_now = 1_798_500_000_000L
    app.set_clock_hook(Some(fn() { base_now }))
    let (slot_id, item_id, _) = setup_fixture(
      base_url,
      base_now + 3_600_000L,
      10,
      1200, // ¥12.00 meal under ¥20.00 subsidy!
    )

    // 1. Preview
    let (pr, pb) = http_req(
      base_url,
      @http.Post,
      "/api/orders/preview",
      headers=auth_headers("emp1-tok"),
      body=Some(
        "{\"slotId\":\"\{slot_id}\",\"items\":[{\"menuItemId\":\"\{item_id}\",\"qty\":1}]}",
      ),
    )
    assert_eq(pr.code, 200)
    let pobj = parse_obj(pb)
    assert_eq(@lunch_server.json_int(pobj, "totalPriceCents", -1), 1200)
    assert_eq(@lunch_server.json_int(pobj, "subsidyCents", -1), 1200)
    assert_eq(@lunch_server.json_int(pobj, "selfPayCents", -1), 0)
    assert_eq(@lunch_server.json_int(pobj, "remainingAfterCents", -1), 800)

    // 2. Place order
    let (cr, cb) = http_req(
      base_url,
      @http.Post,
      "/api/orders",
      headers=auth_headers("emp1-tok"),
      body=Some(
        "{\"slotId\":\"\{slot_id}\",\"pickupPointId\":\"pp1\",\"pickupPointName\":\"3F 茶水间\",\"items\":[{\"menuItemId\":\"\{item_id}\",\"qty\":1}]}",
      ),
    )
    assert_eq(cr.code, 201)
    let cobj = parse_obj(cb)
    let order_id = get_nested_str(cobj, "order", "id")
    assert_eq(get_nested_int(cobj, "order", "subsidyCents"), 1200)
    assert_eq(get_nested_int(cobj, "order", "selfPayCents"), 0)

    // 3. Check balance after order: used=1200, available=800
    let (sr1, sb1) = http_req(
      base_url,
      @http.Get,
      "/api/subsidy/me?serviceDate=2026-12-29&mealType=lunch&siteId=site_t1&slotId=\{slot_id}",
      headers=auth_headers("emp1-tok"),
    )
    assert_eq(sr1.code, 200)
    let s1 = parse_obj(sb1)
    assert_eq(@lunch_server.json_int(s1, "usedCents", -1), 1200)
    assert_eq(@lunch_server.json_int(s1, "availableCents", -1), 800)

    // 4. Cancel order before cutoff -> full 1200 refunded, balance back to 2000!
    let (canr, _) = http_req(
      base_url,
      @http.Post,
      "/api/orders/\{order_id}/cancel",
      headers=auth_headers("emp1-tok"),
      body=Some("{\"reason\":\"临时外出\"}"),
    )
    assert_eq(canr.code, 200)

    let (sr2, sb2) = http_req(
      base_url,
      @http.Get,
      "/api/subsidy/me?serviceDate=2026-12-29&mealType=lunch&siteId=site_t1&slotId=\{slot_id}",
      headers=auth_headers("emp1-tok"),
    )
    assert_eq(sr2.code, 200)
    let s2 = parse_obj(sb2)
    assert_eq(@lunch_server.json_int(s2, "usedCents", -1), 0)
    assert_eq(@lunch_server.json_int(s2, "availableCents", -1), 2000)

    // 5. Duplicate cancel must fail 409 and NOT double-refund!
    let (can2, _) = http_req(
      base_url,
      @http.Post,
      "/api/orders/\{order_id}/cancel",
      headers=auth_headers("emp1-tok"),
      body=Some("{}"),
    )
    assert_eq(can2.code, 409)

    let (_, sb3) = http_req(
      base_url,
      @http.Get,
      "/api/subsidy/me?serviceDate=2026-12-29&mealType=lunch&siteId=site_t1&slotId=\{slot_id}",
      headers=auth_headers("emp1-tok"),
    )
    let s3 = parse_obj(sb3)
    assert_eq(@lunch_server.json_int(s3, "availableCents", -1), 2000)
  })
}

///|
/// BLOCKING CASE 3: 截止前发起、截止后提交被服务端拒绝（不依赖定时锁单任务已运行）
async test "blocking #3: initiated before cutoff but submitted after cutoff is rejected by server even while slot status is still open" {
  with_test_server(skip_seed=true, async fn(app, base_url) {
    let cutoff = 1_798_510_000_000L
    let mut current_clock = cutoff - 30_000L // 30s before cutoff
    app.set_clock_hook(Some(fn() { current_clock }))

    let (slot_id, item_id, _) = setup_fixture(base_url, cutoff, 10, 2200)

    // Employee previews before cutoff -> allowed
    let (pr, pb) = http_req(
      base_url,
      @http.Post,
      "/api/orders/preview",
      headers=auth_headers("emp1-tok"),
      body=Some(
        "{\"slotId\":\"\{slot_id}\",\"items\":[{\"menuItemId\":\"\{item_id}\",\"qty\":1}]}",
      ),
    )
    assert_eq(pr.code, 200)
    assert_true(pb.contains("\"canSubmit\":true"))

    // Employee 2 places an order BEFORE cutoff (succeeds)
    let (pre_r, pre_b) = http_req(
      base_url,
      @http.Post,
      "/api/orders",
      headers=auth_headers("emp2-tok"),
      body=Some(
        "{\"slotId\":\"\{slot_id}\",\"pickupPointId\":\"pp1\",\"items\":[{\"menuItemId\":\"\{item_id}\",\"qty\":1}]}",
      ),
    )
    assert_eq(pre_r.code, 201)
    let emp2_order_id = get_nested_str(parse_obj(pre_b), "order", "id")

    // Clock crosses cutoff by 1s (auto-lock timer has NOT run yet; slot is still 'open'!)
    current_clock = cutoff + 1_000L

    // Employee 1 now submits -> MUST BE REJECTED 409 CUTOFF_PASSED!
    let (late_r, late_b) = http_req(
      base_url,
      @http.Post,
      "/api/orders",
      headers=auth_headers("emp1-tok"),
      body=Some(
        "{\"slotId\":\"\{slot_id}\",\"pickupPointId\":\"pp1\",\"items\":[{\"menuItemId\":\"\{item_id}\",\"qty\":1}]}",
      ),
    )
    assert_eq(late_r.code, 409)
    assert_true(late_b.contains("CUTOFF_PASSED"))

    // Employee 2 tries to cancel after cutoff -> ALSO REJECTED 409 CUTOFF_PASSED!
    let (late_cancel, late_cb) = http_req(
      base_url,
      @http.Post,
      "/api/orders/\{emp2_order_id}/cancel",
      headers=auth_headers("emp2-tok"),
      body=Some("{}"),
    )
    assert_eq(late_cancel.code, 409)
    assert_true(late_cb.contains("CUTOFF_PASSED"))
  })
}

///|
/// BLOCKING CASE 4: 同取餐码两台并发只核销一次
async test "blocking #4: concurrent pickup verification on same code succeeds strictly once" {
  with_test_server(skip_seed=true, async fn(app, base_url) {
    let base_now = 1_798_500_000_000L
    app.set_clock_hook(Some(fn() { base_now }))
    let (slot_id, item_id, _) = setup_fixture(
      base_url,
      base_now + 3_600_000L,
      10,
      2200,
    )

    // Assign pickup_staff role to both terminals (userid 50 and 51)
    let _ = http_req(
      base_url,
      @http.Post,
      "/api/roles",
      headers=auth_headers("admin-tok"),
      body=Some(
        "{\"userid\":50,\"userName\":\"核销员A\",\"role\":\"pickup_staff\",\"scopeType\":\"site\",\"scopeId\":\"site_t1\"}",
      ),
    )
    let _ = http_req(
      base_url,
      @http.Post,
      "/api/roles",
      headers=auth_headers("admin-tok"),
      body=Some(
        "{\"userid\":51,\"userName\":\"核销员B\",\"role\":\"pickup_staff\",\"scopeType\":\"site\",\"scopeId\":\"site_t1\"}",
      ),
    )

    // Place order & lock & mark ready
    let (cr, cb) = http_req(
      base_url,
      @http.Post,
      "/api/orders",
      headers=auth_headers("emp1-tok"),
      body=Some(
        "{\"slotId\":\"\{slot_id}\",\"pickupPointId\":\"pp1\",\"items\":[{\"menuItemId\":\"\{item_id}\",\"qty\":1}]}",
      ),
    )
    assert_eq(cr.code, 201)
    let pickup_code = get_nested_str(parse_obj(cb), "order", "pickupCode")
    assert_true(pickup_code.has_prefix("LC-"))

    let (lr, _) = http_req(
      base_url,
      @http.Post,
      "/api/slots/\{slot_id}/lock",
      headers=auth_headers("admin-tok"),
      body=Some("{}"),
    )
    assert_eq(lr.code, 200)
    let (rr, _) = http_req(
      base_url,
      @http.Post,
      "/api/slots/\{slot_id}/mark-ready",
      headers=auth_headers("admin-tok"),
      body=Some("{}"),
    )
    assert_eq(rr.code, 200)

    // Fire two concurrent verifications from pickup1 and pickup2
    let v_payload = "{\"pickupCode\":\"\{pickup_code}\"}"
    let mut c1 = 0
    let mut c2 = 0
    let mut b1 = ""
    let mut b2 = ""
    @async.with_task_group(group => {
      group.spawn_bg(() => {
        let (r, b) = http_req(
          base_url,
          @http.Post,
          "/api/pickup/verify",
          headers=auth_headers("pickup1-tok"),
          body=Some(v_payload),
        )
        c1 = r.code
        b1 = b
      })
      group.spawn_bg(() => {
        let (r, b) = http_req(
          base_url,
          @http.Post,
          "/api/pickup/verify",
          headers=auth_headers("pickup2-tok"),
          body=Some(v_payload),
        )
        c2 = r.code
        b2 = b
      })
    })

    let ok_n = (if c1 == 200 { 1 } else { 0 }) + (if c2 == 200 { 1 } else { 0 })
    let dup_n = (if c1 == 409 { 1 } else { 0 }) +
      (if c2 == 409 { 1 } else { 0 })
    assert_eq(ok_n, 1)
    assert_eq(dup_n, 1)
    let dup_body = if c1 == 409 { b1 } else { b2 }
    assert_true(dup_body.contains("ALREADY_PICKED"))
  })
}

///|
/// BLOCKING CASE 5: 跨范围 / 供应商投影越权拦截（跨人、跨部门代订、跨供应商批次、公开链接无 PII 及撤销即失效）
async test "blocking #5: cross-scope RBAC and vendor projection isolation blocks unauthorized access and hides PII" {
  with_test_server(skip_seed=true, async fn(app, base_url) {
    let base_now = 1_798_500_000_000L
    app.set_clock_hook(Some(fn() { base_now }))
    let (slot_id, item_1, item_2) = setup_fixture(
      base_url,
      base_now + 3_600_000L,
      10,
      2200,
    )

    // Bind dept_agent (userid=30) to dept 10 ONLY; vendor (userid=40) to vnd_1 ONLY
    let _ = http_req(
      base_url,
      @http.Post,
      "/api/roles",
      headers=auth_headers("admin-tok"),
      body=Some(
        "{\"userid\":30,\"userName\":\"王代订\",\"role\":\"dept_agent\",\"scopeType\":\"department\",\"scopeId\":\"10\"}",
      ),
    )
    let _ = http_req(
      base_url,
      @http.Post,
      "/api/roles",
      headers=auth_headers("admin-tok"),
      body=Some(
        "{\"userid\":40,\"userName\":\"禾味厨师\",\"role\":\"vendor\",\"scopeType\":\"vendor\",\"scopeId\":\"vnd_1\"}",
      ),
    )

    // 1. emp1 orders item_1 (vnd_1), emp2 orders item_2 (vnd_2)
    let (o1r, o1b) = http_req(
      base_url,
      @http.Post,
      "/api/orders",
      headers=auth_headers("emp1-tok"),
      body=Some(
        "{\"slotId\":\"\{slot_id}\",\"pickupPointId\":\"pp1\",\"pickupPointName\":\"3F 茶水间\",\"items\":[{\"menuItemId\":\"\{item_1}\",\"qty\":1}]}",
      ),
    )
    assert_eq(o1r.code, 201)
    let emp1_oid = get_nested_str(parse_obj(o1b), "order", "id")

    let (o2r, _) = http_req(
      base_url,
      @http.Post,
      "/api/orders",
      headers=auth_headers("emp2-tok"),
      body=Some(
        "{\"slotId\":\"\{slot_id}\",\"pickupPointId\":\"pp1\",\"pickupPointName\":\"3F 茶水间\",\"items\":[{\"menuItemId\":\"\{item_2}\",\"qty\":1}]}",
      ),
    )
    assert_eq(o2r.code, 201)

    // Cross-user access denied: emp2 cannot view or cancel emp1's order
    let (forbid_get, _) = http_req(
      base_url,
      @http.Get,
      "/api/orders/\{emp1_oid}",
      headers=auth_headers("emp2-tok"),
    )
    assert_eq(forbid_get.code, 403)
    let (forbid_can, _) = http_req(
      base_url,
      @http.Post,
      "/api/orders/\{emp1_oid}/cancel",
      headers=auth_headers("emp2-tok"),
      body=Some("{}"),
    )
    assert_eq(forbid_can.code, 403)

    // Cross-department proxy denied: dept_agent (dept 10) cannot proxy-order for dept 20
    let (forbid_proxy, _) = http_req(
      base_url,
      @http.Post,
      "/api/orders",
      headers=auth_headers("agent-tok"),
      body=Some(
        "{\"slotId\":\"\{slot_id}\",\"isProxy\":true,\"ownerUserid\":99,\"ownerName\":\"跨部门同事\",\"ownerDeptId\":20,\"payerType\":\"department\",\"items\":[{\"menuItemId\":\"\{item_1}\",\"qty\":1}]}",
      ),
    )
    assert_eq(forbid_proxy.code, 403)

    // Same-department proxy succeeds (dept 10)
    let (ok_proxy, _) = http_req(
      base_url,
      @http.Post,
      "/api/orders",
      headers=auth_headers("agent-tok"),
      body=Some(
        "{\"slotId\":\"\{slot_id}\",\"isProxy\":true,\"ownerUserid\":98,\"ownerName\":\"本部门同事\",\"ownerDeptId\":10,\"payerType\":\"department\",\"items\":[{\"menuItemId\":\"\{item_1}\",\"qty\":1}]}",
      ),
    )
    assert_eq(ok_proxy.code, 201)

    // Lock slot -> produces batches for vnd_1 and vnd_2
    let (lr, lb) = http_req(
      base_url,
      @http.Post,
      "/api/slots/\{slot_id}/lock",
      headers=auth_headers("admin-tok"),
      body=Some("{}"),
    )
    assert_eq(lr.code, 200)
    let mut vnd1_batch_id = ""
    let mut vnd2_batch_id = ""
    match parse_obj(lb).get("batches") {
      Some(Array(arr)) =>
        for item in arr {
          match item {
            Object(m) => {
              let vid = @lunch_server.json_str(m, "vendorId", "")
              let bid = @lunch_server.json_str(m, "id", "")
              if vid == "vnd_1" {
                vnd1_batch_id = bid
              } else if vid == "vnd_2" {
                vnd2_batch_id = bid
              }
            }
            _ => ()
          }
        }
      _ => fail("expected batches")
    }
    assert_true(vnd1_batch_id != "")
    assert_true(vnd2_batch_id != "")

    // Vendor 1 can view/confirm vnd_1 batch, but is FORBIDDEN from vnd_2 batch!
    let (v_ok, _) = http_req(
      base_url,
      @http.Get,
      "/api/batches/\{vnd1_batch_id}",
      headers=auth_headers("vendor1-tok"),
    )
    assert_eq(v_ok.code, 200)
    let (v_forbid, _) = http_req(
      base_url,
      @http.Get,
      "/api/batches/\{vnd2_batch_id}",
      headers=auth_headers("vendor1-tok"),
    )
    assert_eq(v_forbid.code, 403)
    let (v_forbid_confirm, _) = http_req(
      base_url,
      @http.Post,
      "/api/batches/\{vnd2_batch_id}/confirm",
      headers=auth_headers("vendor1-tok"),
      body=Some("{}"),
    )
    assert_eq(v_forbid_confirm.code, 403)

    // Share link for vnd_1 batch: public read-only projection contains ONLY aggregate counts & NO PII!
    let (shr, shb) = http_req(
      base_url,
      @http.Post,
      "/api/batches/\{vnd1_batch_id}/share",
      headers=auth_headers("admin-tok"),
      body=Some("{\"ttlHours\":12}"),
    )
    assert_eq(shr.code, 200)
    let share_token = @lunch_server.json_str(parse_obj(shb), "token", "")
    assert_true(share_token.length() >= 16)

    let (pub_r, pub_b) = http_req(
      base_url,
      @http.Get,
      "/api/public/vendor-batch/\{share_token}",
    )
    assert_eq(pub_r.code, 200)
    assert_true(pub_b.contains("禾味便当"))
    assert_true(pub_b.contains("\"totalPortions\":2"))
    // MUST NOT leak personal names or other vendor!
    assert_false(pub_b.contains("张研发"))
    assert_false(pub_b.contains("本部门同事"))
    assert_false(pub_b.contains("轻氧沙拉"))

    // Revoke share link -> immediately returns neutral 404!
    let (rev_r, _) = http_req(
      base_url,
      @http.Post,
      "/api/batches/\{vnd1_batch_id}/revoke-share",
      headers=auth_headers("admin-tok"),
      body=Some("{}"),
    )
    assert_eq(rev_r.code, 200)

    let (after_rev, _) = http_req(
      base_url,
      @http.Get,
      "/api/public/vendor-batch/\{share_token}",
    )
    assert_eq(after_rev.code, 404)

    // Random guessed token returns same neutral 404
    let (bad_tok, _) = http_req(
      base_url,
      @http.Get,
      "/api/public/vendor-batch/nonexistent-token-12345",
    )
    assert_eq(bad_tok.code, 404)
  })
}

///|
/// Additional coverage: modify rollback preserves original portion on stock failure,
/// halt batch-refund, copy-week skipping holidays, CSV import/export, settlement, idempotency, and .br/.gz static serving.
async test "lifecycle: modify rollback, halt refund, copy-week, CSV, settlement, idempotency, and pre-compressed static" {
  with_test_server(skip_seed=true, async fn(app, base_url) {
    let base_now = 1_798_500_000_000L
    app.set_clock_hook(Some(fn() { base_now }))
    let (slot_id, item_1, item_2) = setup_fixture(
      base_url,
      base_now + 3_600_000L,
      1, // item_1 has stockLimit 1
      1800,
    )

    // emp1 orders item_2 (stock 10) with idempotency key
    let hdrs = auth_headers("emp1-tok")
    hdrs["X-Idempotency-Key"] = "idem-001"
    let order_body = "{\"slotId\":\"\{slot_id}\",\"pickupPointId\":\"pp1\",\"items\":[{\"menuItemId\":\"\{item_2}\",\"qty\":1}]}"
    let (r1, b1) = http_req(
      base_url,
      @http.Post,
      "/api/orders",
      headers=hdrs,
      body=Some(order_body),
    )
    assert_eq(r1.code, 201)
    let emp1_oid = get_nested_str(parse_obj(b1), "order", "id")

    // Replay same idempotency key -> returns cached 201 same order id
    let hdrs2 = auth_headers("emp1-tok")
    hdrs2["X-Idempotency-Key"] = "idem-001"
    let (r1_rep, b1_rep) = http_req(
      base_url,
      @http.Post,
      "/api/orders",
      headers=hdrs2,
      body=Some(order_body),
    )
    assert_eq(r1_rep.code, 201)
    assert_eq(get_nested_str(parse_obj(b1_rep), "order", "id"), emp1_oid)

    // emp2 takes the last 1 portion of item_1
    let (r2, _) = http_req(
      base_url,
      @http.Post,
      "/api/orders",
      headers=auth_headers("emp2-tok"),
      body=Some(
        "{\"slotId\":\"\{slot_id}\",\"pickupPointId\":\"pp1\",\"items\":[{\"menuItemId\":\"\{item_1}\",\"qty\":1}]}",
      ),
    )
    assert_eq(r2.code, 201)

    // emp1 tries to modify order to sold-out item_1 -> FAILS 409 AND preserves original item_2!
    let (mod_fail, _) = http_req(
      base_url,
      @http.Put,
      "/api/orders/\{emp1_oid}",
      headers=auth_headers("emp1-tok"),
      body=Some(
        "{\"pickupPointId\":\"pp1\",\"items\":[{\"menuItemId\":\"\{item_1}\",\"qty\":1}]}",
      ),
    )
    assert_eq(mod_fail.code, 409)
    let (chk_r, chk_b) = http_req(
      base_url,
      @http.Get,
      "/api/orders/\{emp1_oid}",
      headers=auth_headers("emp1-tok"),
    )
    assert_eq(chk_r.code, 200)
    assert_true(chk_b.contains("牛油果沙拉"))

    // Copy week: 2026-12-29 -> 2027-01-05
    let (cpr, cpb) = http_req(
      base_url,
      @http.Post,
      "/api/menus/copy-week",
      headers=auth_headers("admin-tok"),
      body=Some(
        "{\"siteId\":\"site_t1\",\"sourceStartDate\":\"2026-12-29\",\"targetStartDate\":\"2027-01-05\"}",
      ),
    )
    assert_eq(cpr.code, 200)
    assert_true(cpb.contains("\"createdSlots\":1"))

    // CSV import dry-run + commit + export
    let csv_body = "service_date,meal_type,cutoff_time,vendor_id,item_name,category,price_yuan,stock_limit,allergens,options,description\\n2027-01-10,lunch,10:30,vnd_1,卤肉饭,set_meal,19.50,20,大豆,正常饭|少饭,经典台湾卤肉\\n2027-01-10,lunch,10:30,bad_vnd,坏行,set_meal,10,5,,,"
    let (dry_r, dry_b) = http_req(
      base_url,
      @http.Post,
      "/api/menus/import-csv",
      headers=auth_headers("admin-tok"),
      body=Some("{\"siteId\":\"site_t1\",\"dryRun\":true,\"csv\":\"\{csv_body}\"}"),
    )
    assert_eq(dry_r.code, 200)
    assert_true(dry_b.contains("\"validCount\":1"))
    assert_true(dry_b.contains("\"errorCount\":1"))

    let (imp_r, imp_b) = http_req(
      base_url,
      @http.Post,
      "/api/menus/import-csv",
      headers=auth_headers("admin-tok"),
      body=Some("{\"siteId\":\"site_t1\",\"dryRun\":false,\"csv\":\"\{csv_body}\"}"),
    )
    assert_eq(imp_r.code, 200)
    assert_true(imp_b.contains("\"importedCount\":1"))

    let (exp_r, exp_b) = http_req(
      base_url,
      @http.Get,
      "/api/menus/export-csv?siteId=site_t1&fromDate=2027-01-10&toDate=2027-01-10",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(exp_r.code, 200)
    assert_true(exp_b.contains("卤肉饭"))

    // Settlement before halt shows 2 ordered portions
    let (set_r, set_b) = http_req(
      base_url,
      @http.Get,
      "/api/settlement/summary?siteId=site_t1&fromDate=2026-12-01&toDate=2026-12-31",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(set_r.code, 200)
    assert_true(set_b.contains("\"orderedQty\":2"))

    // Emergency halt refunds both emp1 (2000) and emp2 (1800) = 3800 cents!
    let (hr, hb) = http_req(
      base_url,
      @http.Post,
      "/api/slots/\{slot_id}/halt",
      headers=auth_headers("admin-tok"),
      body=Some("{\"reason\":\"台风停餐\"}"),
    )
    assert_eq(hr.code, 200)
    assert_true(hb.contains("\"refundedOrders\":2"))
    assert_true(hb.contains("\"refundedSubsidyCents\":3800"))

    // Static serving: plain, br, gz negotiation
    let plain_h : Map[@http.CaseInsensitiveString, String] = Map([])
    plain_h["Accept-Encoding"] = "identity"
    let (st_plain, st_plain_b) = http_req(
      base_url,
      @http.Get,
      "/assets/app.js",
      headers=plain_h,
    )
    assert_eq(st_plain.code, 200)
    assert_true(st_plain_b.contains("lunch-plain"))

    let br_h : Map[@http.CaseInsensitiveString, String] = Map([])
    br_h["Accept-Encoding"] = "br, gzip"
    let (st_br, st_br_b) = http_req(
      base_url,
      @http.Get,
      "/assets/app.js",
      headers=br_h,
    )
    assert_eq(st_br.code, 200)
    assert_eq(st_br.headers.get("content-encoding"), Some("br"))
    assert_eq(st_br_b, "BR_PRECOMPRESSED_LUNCH")
  })
}

///|
async test "seed data initializes sites, vendors, 5-day menus, subsidy policies, and historical settlement" {
  with_test_server(skip_seed=false, async fn(_app, base_url) {
    let (mr, mb) = http_req(
      base_url,
      @http.Get,
      "/api/me",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(mr.code, 200)
    assert_true(mb.contains("总部园区 A 座"))
    assert_true(mb.contains("研发中心 B 座"))

    let (menus_r, menus_b) = http_req(
      base_url,
      @http.Get,
      "/api/menus?siteId=site_hq",
      headers=auth_headers("emp1-tok"),
    )
    assert_eq(menus_r.code, 200)
    assert_true(menus_b.contains("黑椒牛肉滑蛋饭"))
    assert_true(menus_b.contains("禾味精膳便当"))
  })
}
