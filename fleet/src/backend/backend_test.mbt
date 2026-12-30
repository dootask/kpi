///|
/// Comprehensive unit & HTTP integration tests for DooTask Fleet backend:
/// - Auth 401 enforcement
/// - Strict BEGIN IMMEDIATE vehicle conflict lock (HTTP 409 VEHICLE_CONFLICT)
/// - Maintenance / retired vehicle booking rejection (HTTP 409 VEHICLE_UNAVAILABLE)
/// - Full trip lifecycle: create -> approve/reassign -> checkout -> return
///   with odometer monotonicity validation and automatic vehicle odometer update
/// - Per-vehicle monthly operating cost & cost-per-100km analytics
/// - Insurance / inspection / maintenance date & mileage alerts + periodic alert push
/// - Attachment whitelist XSS protection (.svg/.html rejected with 400) + 60s one-time short link
/// - Precompressed .br / .gz static asset serving with Vary: Accept-Encoding

///|
async fn with_test_server(
  skip_seed~ : Bool = true,
  f : async (AppState, String) -> Unit,
) -> Unit {
  let suffix = @plugin_kit.random_hex(6)
  let base_dir = "/tmp/dootask-fleet-test-\{suffix}"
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
    b"<!doctype html><html><body>FLEET_SPA</body></html>",
  )
  @fs.write_file(
    "\{static_dir}/assets/app.js",
    b"console.log('fleet-plain');",
  )
  @fs.write_file(
    "\{static_dir}/assets/app.js.br",
    b"BR_FLEET_BYTES",
  )
  @fs.write_file(
    "\{static_dir}/assets/app.js.gz",
    b"GZ_FLEET_BYTES",
  )

  let config : AppConfig = {
    db_path: "\{base_dir}/fleet.db",
    uploads_dir,
    static_dir,
    dootask_server: "http://127.0.0.1:9",
    app_id: "fleet",
    app_secret: "",
    admin_user_ids: [1],
    default_alert_dialog_id: 9001,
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
            nickname: "车队管理员",
            email: "admin@fleet.local",
            avatar: "",
            is_admin: true,
            token: tok,
          })
        "emp-tok" =>
          Some({
            userid: 10,
            nickname: "张三",
            email: "zhangsan@fleet.local",
            avatar: "",
            is_admin: false,
            token: tok,
          })
        "emp2-tok" =>
          Some({
            userid: 20,
            nickname: "李四",
            email: "lisi@fleet.local",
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
async fn http_json_req(
  meth : String,
  url : String,
  token~ : String = "",
  body~ : Json? = None,
) -> (Int, Json) {
  let headers : Map[@http.CaseInsensitiveString, String] = Map([])
  if token != "" {
    headers["Authorization"] = "Bearer \{token}"
  }
  let (resp, resp_body) = match meth {
    "GET" => @http.get(url, headers~)
    "PUT" => {
      headers["Content-Type"] = "application/json"
      let payload = match body {
        Some(j) => j.stringify()
        None => "{}"
      }
      @http.put(url, payload, headers~)
    }
    _ => {
      headers["Content-Type"] = "application/json"
      let payload = match body {
        Some(j) => j.stringify()
        None => "{}"
      }
      @http.post(url, payload, headers~)
    }
  }
  let text = resp_body.text()
  let parsed = @json.parse(text) catch { _ => Json::string(text) }
  (resp.code, parsed)
}

///|
fn as_obj(j : Json) -> Map[String, Json] {
  match j {
    Object(m) => m
    _ => Map([])
  }
}

///|
async test "health, 401 auth enforcement, and precompressed br/gz static serving" {
  with_test_server(skip_seed=false, fn(_app, base) {
    // 1. Health check public
    let (h_code, h_json) = http_json_req("GET", "\{base}/api/health")
    assert_eq(h_code, 200)
    assert_eq(json_str(as_obj(h_json), "service", ""), "fleet")

    // 2. Unauthenticated /api/me & /api/vehicles -> 401
    let (unauth_code, _) = http_json_req("GET", "\{base}/api/me")
    assert_eq(unauth_code, 401)
    let (bad_tok_code, _) = http_json_req(
      "GET",
      "\{base}/api/vehicles",
      token="invalid-tok",
    )
    assert_eq(bad_tok_code, 401)

    // 3. Seeded vehicles & trips accessible with valid token
    let (v_code, v_json) = http_json_req(
      "GET",
      "\{base}/api/vehicles",
      token="admin-tok",
    )
    assert_eq(v_code, 200)
    match as_obj(v_json).get("items") {
      Some(Array(arr)) => assert_eq(arr.length(), 4)
      _ => fail("expected 4 seeded vehicles")
    }

    // 4. Static .br negotiation + Vary: Accept-Encoding
    let br_h : Map[@http.CaseInsensitiveString, String] = Map([])
    br_h["Accept-Encoding"] = "gzip, deflate, br"
    let (br_resp, br_data) = @http.get("\{base}/assets/app.js", headers=br_h)
    assert_eq(br_resp.code, 200)
    assert_eq(br_resp.headers.get("content-encoding"), Some("br"))
    assert_eq(br_resp.headers.get("vary"), Some("Accept-Encoding"))
    assert_eq(br_data.text(), "BR_FLEET_BYTES")

    // 5. Static .gz negotiation
    let gz_h : Map[@http.CaseInsensitiveString, String] = Map([])
    gz_h["Accept-Encoding"] = "gzip"
    let (gz_resp, gz_data) = @http.get("\{base}/assets/app.js", headers=gz_h)
    assert_eq(gz_resp.code, 200)
    assert_eq(gz_resp.headers.get("content-encoding"), Some("gzip"))
    assert_eq(gz_data.text(), "GZ_FLEET_BYTES")

    // 6. Missing asset returns 404, SPA route returns index.html
    let (miss_resp, _) = @http.get("\{base}/assets/does-not-exist.js")
    assert_eq(miss_resp.code, 404)
    let (spa_resp, spa_body) = @http.get("\{base}/apps/fleet/vehicles")
    assert_eq(spa_resp.code, 200)
    assert_true(spa_body.text().contains("FLEET_SPA"))
  })
}

///|
async test "vehicle conflict lock 409 VEHICLE_CONFLICT and maintenance vehicle block" {
  with_test_server(skip_seed=true, fn(_app, base) {
    // Create 1 available vehicle & 1 maintenance vehicle
    let v1_body : Json = {
      "plateNo": "京A·10001",
      "brand": "别克",
      "model": "GL8",
      "vehicleType": "mpv",
      "fuelType": "petrol",
      "seats": 7,
      "currentOdometer": 10000,
      "status": "available",
    }
    let (c1, j1) = http_json_req(
      "POST",
      "\{base}/api/vehicles",
      token="admin-tok",
      body=Some(v1_body),
    )
    assert_eq(c1, 201)
    let v1_id = json_str(as_obj(as_obj(j1).get("vehicle").unwrap()), "id", "")

    let v2_body : Json = {
      "plateNo": "京A·20002",
      "brand": "福田",
      "model": "风景G7",
      "vehicleType": "van",
      "fuelType": "diesel",
      "seats": 6,
      "currentOdometer": 50000,
      "status": "maintenance",
    }
    let (c2, j2) = http_json_req(
      "POST",
      "\{base}/api/vehicles",
      token="admin-tok",
      body=Some(v2_body),
    )
    assert_eq(c2, 201)
    let v2_id = json_str(as_obj(as_obj(j2).get("vehicle").unwrap()), "id", "")

    let now = @plugin_kit.now_ms()
    let t_start = now + 3_600_000L
    let t_end = now + 4L * 3_600_000L

    // Attempt booking maintenance vehicle -> HTTP 409 VEHICLE_UNAVAILABLE
    let m_trip : Json = {
      "vehicleId": Json::string(v2_id),
      "startAt": Json::number(t_start.to_double()),
      "endAt": Json::number(t_end.to_double()),
      "origin": "总部",
      "destination": "仓库",
      "purpose": "物料运送",
      "passengers": 2,
    }
    let (mc, mj) = http_json_req(
      "POST",
      "\{base}/api/trips",
      token="emp-tok",
      body=Some(m_trip),
    )
    assert_eq(mc, 409)
    assert_eq(json_str(as_obj(mj), "code", ""), "VEHICLE_UNAVAILABLE")

    // Create trip 1 on v1 and approve it
    let t1_body : Json = {
      "vehicleId": Json::string(v1_id),
      "startAt": Json::number(t_start.to_double()),
      "endAt": Json::number(t_end.to_double()),
      "origin": "总部",
      "destination": "机场T3",
      "purpose": "接待客户",
      "passengers": 4,
    }
    let (tc1, tj1) = http_json_req(
      "POST",
      "\{base}/api/trips",
      token="emp-tok",
      body=Some(t1_body),
    )
    assert_eq(tc1, 201)
    let trip1 = as_obj(as_obj(tj1).get("trip").unwrap())
    let trip1_id = json_str(trip1, "id", "")
    let trip1_no = json_str(trip1, "requestNo", "")

    let (ac1, _) = http_json_req(
      "POST",
      "\{base}/api/trips/\{trip1_id}/approve",
      token="admin-tok",
      body=Some({ "approvalNote": "同意派车" }),
    )
    assert_eq(ac1, 200)

    // Overlapping trip 2 on v1 -> HTTP 409 VEHICLE_CONFLICT naming requestNo & applicant
    let t2_body : Json = {
      "vehicleId": Json::string(v1_id),
      "startAt": Json::number((t_start + 1_800_000L).to_double()),
      "endAt": Json::number((t_end + 1_800_000L).to_double()),
      "origin": "总部",
      "destination": "政务中心",
      "purpose": "递交材料",
      "passengers": 2,
    }
    let (tc2, tj2) = http_json_req(
      "POST",
      "\{base}/api/trips",
      token="emp2-tok",
      body=Some(t2_body),
    )
    assert_eq(tc2, 409)
    assert_eq(json_str(as_obj(tj2), "code", ""), "VEHICLE_CONFLICT")
    let conflict_msg = json_str(as_obj(tj2), "message", "")
    assert_true(conflict_msg.contains(trip1_no))
    assert_true(conflict_msg.contains("张三"))

    // Non-overlapping trip after t_end succeeds
    let t3_body : Json = {
      "vehicleId": Json::string(v1_id),
      "startAt": Json::number(t_end.to_double()),
      "endAt": Json::number((t_end + 7_200_000L).to_double()),
      "origin": "总部",
      "destination": "高新区",
      "purpose": "客户回访",
      "passengers": 2,
    }
    let (tc3, _) = http_json_req(
      "POST",
      "\{base}/api/trips",
      token="emp2-tok",
      body=Some(t3_body),
    )
    assert_eq(tc3, 201)
  })
}

///|
async test "checkout/return odometer monotonicity, vehicle odometer sync, and monthly cost per 100km" {
  with_test_server(skip_seed=true, fn(_app, base) {
    // Create vehicle at 15,000 km
    let (vc, vj) = http_json_req(
      "POST",
      "\{base}/api/vehicles",
      token="admin-tok",
      body=Some({
        "plateNo": "京AD·55555",
        "brand": "比亚迪",
        "model": "汉EV",
        "vehicleType": "sedan",
        "fuelType": "ev",
        "seats": 5,
        "currentOdometer": 15000,
      }),
    )
    if vc != 201 {
      fail("POST /api/vehicles failed: \{vc} \{vj.stringify()}")
    }
    let vid = json_str(as_obj(as_obj(vj).get("vehicle").unwrap()), "id", "")

    let now = @plugin_kit.now_ms()
    let (_, tj) = http_json_req(
      "POST",
      "\{base}/api/trips",
      token="emp-tok",
      body=Some({
        "vehicleId": Json::string(vid),
        "startAt": Json::number((now - 3_600_000L).to_double()),
        "endAt": Json::number((now + 3_600_000L).to_double()),
        "origin": "总部",
        "destination": "产业园",
        "purpose": "项目巡检",
      }),
    )
    let tid = json_str(as_obj(as_obj(tj).get("trip").unwrap()), "id", "")

    let (ap_code, _) = http_json_req(
      "POST",
      "\{base}/api/trips/\{tid}/approve",
      token="admin-tok",
      body=Some({}),
    )
    assert_eq(ap_code, 200)

    // Checkout without explicit startOdometer -> auto-fills 15000 km
    let (co_code, co_json) = http_json_req(
      "POST",
      "\{base}/api/trips/\{tid}/checkout",
      token="emp-tok",
      body=Some({ "checkoutNote": "已领钥匙" }),
    )
    assert_eq(co_code, 200)
    let co_trip = as_obj(as_obj(co_json).get("trip").unwrap())
    assert_eq(json_int(co_trip, "startOdometer", 0), 15000)
    assert_eq(json_str(co_trip, "status", ""), "in_use")

    // Return with endOdometer < startOdometer -> HTTP 400 INVALID_ODOMETER
    let (bad_ret, bad_json) = http_json_req(
      "POST",
      "\{base}/api/trips/\{tid}/return",
      token="emp-tok",
      body=Some({ "endOdometer": 14950 }),
    )
    assert_eq(bad_ret, 400)
    assert_eq(json_str(as_obj(bad_json), "code", ""), "INVALID_ODOMETER")

    // Valid return at 15200 km (+200 km) with parking 30 + toll 50 = 80
    let (ret_code, ret_json) = http_json_req(
      "POST",
      "\{base}/api/trips/\{tid}/return",
      token="emp-tok",
      body=Some({
        "endOdometer": 15200,
        "parkingFee": 30,
        "tollFee": 50,
        "fuelFee": 0,
        "vehicleCondition": "normal",
        "returnNote": "停回地库",
      }),
    )
    assert_eq(ret_code, 200)
    let ret_trip = as_obj(as_obj(ret_json).get("trip").unwrap())
    assert_eq(json_int(ret_trip, "tripDistanceKm", 0), 200)
    assert_eq(json_str(ret_trip, "status", ""), "returned")

    // Vehicle currentOdometer updated to 15200 and status restored to available
    let (_, vg) = http_json_req(
      "GET",
      "\{base}/api/vehicles/\{vid}",
      token="admin-tok",
    )
    let v_after = as_obj(as_obj(vg).get("vehicle").unwrap())
    assert_eq(json_int(v_after, "currentOdometer", 0), 15200)
    assert_eq(json_str(v_after, "status", ""), "available")

    // Add 120 yuan charging cost -> total monthly cost = 80 + 120 = 200 yuan for 200 km -> 100 yuan / 100 km
    let today = format_date_cn(now)
    let cur_month = format_month_cn(now)
    let (cc, _) = http_json_req(
      "POST",
      "\{base}/api/costs",
      token="admin-tok",
      body=Some({
        "vehicleId": Json::string(vid),
        "recordType": "charge",
        "recordDate": Json::string(today),
        "amount": 120,
        "energyQty": 80,
        "vendor": "特来电",
      }),
    )
    assert_eq(cc, 201)

    let (mc, mj) = http_json_req(
      "GET",
      "\{base}/api/costs?month=\{cur_month}",
      token="admin-tok",
    )
    assert_eq(mc, 200)
    match as_obj(mj).get("summary") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 1)
        let s0 = as_obj(arr[0])
        assert_eq(json_int(s0, "totalDistanceKm", 0), 200)
        assert_eq(json_double(s0, "totalCost", 0.0), 200.0)
        assert_eq(json_double(s0, "costPer100Km", 0.0), 100.0)
      }
      _ => fail("expected monthly summary")
    }
  })
}

///|
async test "expiry & mileage alerts, periodic group push, and attachment XSS + 60s short link" {
  with_test_server(skip_seed=true, fn(app, base) {
    let pushed_msgs : Array[(Int32, String)] = []
    app.set_group_notify_hook(
      Some(fn(dialog_id, text) {
        pushed_msgs.push((dialog_id, text))
        true
      }),
    )

    let now = @plugin_kit.now_ms()
    let due_in_10d = format_date_cn(now + 10L * 86_400_000L)
    let (vc, vj) = http_json_req(
      "POST",
      "\{base}/api/vehicles",
      token="admin-tok",
      body=Some({
        "plateNo": "京A·99999",
        "brand": "丰田",
        "model": "考斯特",
        "vehicleType": "mpv",
        "fuelType": "petrol",
        "seats": 19,
        "currentOdometer": 49500,
        "inspectionDueDate": Json::string(due_in_10d),
        "compulsoryInsuranceDue": Json::string(due_in_10d),
        "nextMaintenanceKm": 50000,
      }),
    )
    if vc != 201 {
      fail("test4 POST /api/vehicles failed: \{vc} \{vj.stringify()}")
    }
    let vid = json_str(as_obj(as_obj(vj).get("vehicle").unwrap()), "id", "")

    // Check /api/alerts returns inspection + compulsory_insurance + maintenance_km (3 alerts)
    let (al_code, al_json) = http_json_req(
      "GET",
      "\{base}/api/alerts",
      token="admin-tok",
    )
    assert_eq(al_code, 200)
    match as_obj(al_json).get("items") {
      Some(Array(arr)) => assert_eq(arr.length(), 3)
      _ => fail("expected 3 alerts")
    }

    // Run alert scan -> pushes digest to default_alert_dialog_id (9001)
    let (scan_cnt, pushed) = app.run_alert_scan(auto_push=true)
    assert_eq(scan_cnt, 3)
    assert_true(pushed)
    assert_eq(pushed_msgs.length(), 1)
    assert_eq(pushed_msgs[0].0, 9001)
    assert_true(pushed_msgs[0].1.contains("京A·99999"))

    // Create a trip and test attachment whitelist XSS guard + 60s one-time short link
    let (_, tj) = http_json_req(
      "POST",
      "\{base}/api/trips",
      token="emp-tok",
      body=Some({
        "vehicleId": Json::string(vid),
        "startAt": Json::number((now + 3_600_000L).to_double()),
        "endAt": Json::number((now + 7_200_000L).to_double()),
        "origin": "总部",
        "destination": "会展中心",
        "purpose": "大巴接驳",
      }),
    )
    let tid = json_str(as_obj(as_obj(tj).get("trip").unwrap()), "id", "")

    // Reject .svg XSS upload -> HTTP 400
    let svg_b64 = @plugin_kit.base64_encode(
      b"<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>",
    )
    let (xss_code, _) = http_json_req(
      "POST",
      "\{base}/api/trips/\{tid}/attachments",
      token="emp-tok",
      body=Some({
        "filename": "evil.svg",
        "mime": "image/svg+xml",
        "stage": "return",
        "contentBase64": Json::string(svg_b64),
      }),
    )
    assert_eq(xss_code, 400)

    // Accept valid PNG magic bytes
    let png_bytes : Bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde"
    let png_b64 = @plugin_kit.base64_encode(png_bytes)
    let (ok_code, ok_json) = http_json_req(
      "POST",
      "\{base}/api/trips/\{tid}/attachments",
      token="emp-tok",
      body=Some({
        "filename": "odometer.png",
        "mime": "image/png",
        "stage": "return",
        "contentBase64": Json::string(png_b64),
      }),
    )
    assert_eq(ok_code, 201)
    let att_id = json_str(
      as_obj(as_obj(ok_json).get("attachment").unwrap()),
      "id",
      "",
    )

    // Sign 60s one-time link -> first GET 200, second GET 404
    let (sign_code, sign_json) = http_json_req(
      "POST",
      "\{base}/api/attachments/\{att_id}/sign",
      token="emp-tok",
      body=Some({ "inline": true }),
    )
    assert_eq(sign_code, 200)
    let dl_url = json_str(as_obj(sign_json), "url", "")
    assert_true(dl_url.has_prefix("/apps/fleet/api/downloads/"))

    let (d1, d1_body) = @http.get("\{base}\{dl_url}")
    assert_eq(d1.code, 200)
    assert_eq(d1_body.binary(), png_bytes)

    let (d2, _) = @http.get("\{base}\{dl_url}")
    assert_eq(d2.code, 404)
  })
}

///|
test "domain: cost per 100km, rounding, and expiry/mileage alert rules" {
  assert_eq(@fleet_server.round2(12.345), 12.35)
  assert_eq(@fleet_server.calc_cost_per_100km(250.0, 200), 125.0)
  assert_eq(@fleet_server.calc_cost_per_100km(250.0, 0), 0.0)
  assert_eq(@fleet_server.normalize_plate_no("  京a·88888 "), "京A·88888")

  // Ensure format_date_cn accepts millisecond timestamp (2026-12-26 UTC+8)
  let ms = @plugin_kit.datetime_to_unix_ms(2026, 12, 26, hour=4, minute=0)
  assert_eq(@fleet_server.format_date_cn(ms), "2026-12-26")
  assert_eq(@fleet_server.days_until_ymd("2027-01-05", ms), Some(10))
}

///|
async test "reassignment approval, damaged return -> maintenance, and export 60s short link" {
  with_test_server(skip_seed=true, (app, base) => {
    let notified : Array[(Int32, String)] = []
    app.set_notify_hook(
      Some(fn(uid, text) {
        notified.push((uid, text))
        true
      }),
    )

    let (_, j1) = http_json_req(
      "POST",
      "\{base}/api/vehicles",
      token="admin-tok",
      body=Some({
        "plateNo": "京A·70001",
        "brand": "大众",
        "model": "帕萨特",
        "currentOdometer": 8000,
      }),
    )
    let v1 = @fleet_server.json_str(as_obj(as_obj(j1).get("vehicle").unwrap()), "id", "")

    let (_, j2) = http_json_req(
      "POST",
      "\{base}/api/vehicles",
      token="admin-tok",
      body=Some({
        "plateNo": "京A·70002",
        "brand": "丰田",
        "model": "凯美瑞",
        "currentOdometer": 12000,
      }),
    )
    let v2 = @fleet_server.json_str(as_obj(as_obj(j2).get("vehicle").unwrap()), "id", "")

    let now = @plugin_kit.now_ms()
    let (_, tj) = http_json_req(
      "POST",
      "\{base}/api/trips",
      token="emp-tok",
      body=Some({
        "vehicleId": Json::string(v1),
        "startAt": Json::number((now + 1_000_000L).to_double()),
        "endAt": Json::number((now + 5_000_000L).to_double()),
        "origin": "总部",
        "destination": "客户公司",
        "purpose": "商务洽谈",
      }),
    )
    let tid = @fleet_server.json_str(as_obj(as_obj(tj).get("trip").unwrap()), "id", "")

    // Admin approves and reassigns to v2
    let (ac, aj) = http_json_req(
      "POST",
      "\{base}/api/trips/\{tid}/approve",
      token="admin-tok",
      body=Some({
        "vehicleId": Json::string(v2),
        "driverName": "专职司机老李",
        "approvalNote": "改派凯美瑞",
      }),
    )
    assert_eq(ac, 200)
    let approved = as_obj(as_obj(aj).get("trip").unwrap())
    assert_eq(@fleet_server.json_str(approved, "vehicleId", ""), v2)
    assert_eq(@fleet_server.json_str(approved, "driverName", ""), "专职司机老李")
    assert_true(notified.length() >= 1)

    // Checkout & return with damaged condition -> v2 automatically switches to maintenance
    let (co, _) = http_json_req(
      "POST",
      "\{base}/api/trips/\{tid}/checkout",
      token="emp-tok",
      body=Some({}),
    )
    assert_eq(co, 200)

    let (rc, _) = http_json_req(
      "POST",
      "\{base}/api/trips/\{tid}/return",
      token="emp-tok",
      body=Some({
        "endOdometer": 12085,
        "vehicleCondition": "damaged",
        "returnNote": "右前保险杠轻微剐蹭",
      }),
    )
    assert_eq(rc, 200)

    let (_, v2_after_j) = http_json_req(
      "GET",
      "\{base}/api/vehicles/\{v2}",
      token="admin-tok",
    )
    let v2_after = as_obj(as_obj(v2_after_j).get("vehicle").unwrap())
    assert_eq(@fleet_server.json_str(v2_after, "status", ""), "maintenance")
    assert_eq(@fleet_server.json_int(v2_after, "currentOdometer", 0), 12085)

    // Export 60s one-time link
    let payload_b64 = @plugin_kit.base64_encode(b"XLSX_BINARY_CONTENT")
    let (ec, ej) = http_json_req(
      "POST",
      "\{base}/api/exports",
      token="admin-tok",
      body=Some({
        "filename": "fleet-report.xlsx",
        "contentBase64": Json::string(payload_b64),
      }),
    )
    assert_eq(ec, 200)
    let dl_url = @fleet_server.json_str(as_obj(ej), "url", "")
    let (g1, g1b) = @http.get("\{base}\{dl_url}")
    assert_eq(g1.code, 200)
    assert_eq(g1b.text(), "XLSX_BINARY_CONTENT")
    let (g2, _) = @http.get("\{base}\{dl_url}")
    assert_eq(g2.code, 404)
  })
}

///|
async test "federated unified-search: 401 auth, empty term, vehicle & trip hits, pagination, i18n tags, and open.query" {
  with_test_server(skip_seed=false, (_app, base) => {
    // 1. Unauthenticated / invalid token -> 401
    let (r401, _) = @http.get("\{base}/api/unified-search?term=GL8")
    assert_eq(r401.code, 401)
    let bad_h : Map[@http.CaseInsensitiveString, String] = Map([])
    bad_h["Authorization"] = "Bearer bad-token"
    let (r401_bad, _) = @http.get(
      "\{base}/api/unified-search?term=GL8",
      headers=bad_h,
    )
    assert_eq(r401_bad.code, 401)

    let zh_admin : Map[@http.CaseInsensitiveString, String] = Map([])
    zh_admin["Authorization"] = "Bearer admin-tok"
    zh_admin["Accept-Language"] = "zh-CN"

    let en_emp : Map[@http.CaseInsensitiveString, String] = Map([])
    en_emp["Authorization"] = "Bearer emp-tok"
    en_emp["Accept-Language"] = "en-US"

    // 2. Empty term -> { entries: [], isPaginated: false, cursor: null }
    let (r_empty, b_empty) = @http.get(
      "\{base}/api/unified-search?term=",
      headers=zh_admin,
    )
    assert_eq(r_empty.code, 200)
    let empty_obj = as_obj(@json.parse(b_empty.text()))
    match empty_obj.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => fail("expected empty entries array")
    }
    assert_eq(json_bool(empty_obj, "isPaginated", true), false)
    assert_eq(empty_obj.get("cursor"), Some(Json::null()))

    // 3. Vehicle + trip hit by plate / model (also works via /apps/fleet/api/unified-search & q= fallback)
    let (r_gl8, b_gl8) = @http.get(
      "\{base}/apps/fleet/api/unified-search?q=GL8",
      headers=zh_admin,
    )
    assert_eq(r_gl8.code, 200)
    let gl8_obj = as_obj(@json.parse(b_gl8.text()))
    let gl8_entries = match gl8_obj.get("entries") {
      Some(Array(arr)) => arr
      _ => fail("expected array for GL8 search")
    }
    // Seed has 1 GL8 vehicle + 2 GL8 trips = 3 hits
    assert_eq(gl8_entries.length(), 3)

    let allowed_tones = ["success", "danger", "warning", "info", "muted"]
    let mut saw_vehicle = false
    let mut saw_booking = false
    let seen_ids : Array[String] = []
    for item in gl8_entries {
      let eo = as_obj(item)
      let eid = json_str(eo, "id", "")
      assert_true(!seen_ids.contains(eid))
      seen_ids.push(eid)
      assert_true(json_str(eo, "title", "") != "")
      assert_true(json_str(eo, "desc", "") != "")
      assert_true(json_str(eo, "activity", "") != "")
      assert_eq(json_str(eo, "icon", "x"), "")

      // tags <= 3 & valid tones
      let tags = match eo.get("tags") {
        Some(Array(t)) => t
        _ => fail("expected tags array")
      }
      assert_true(tags.length() >= 1 && tags.length() <= 3)
      for tg in tags {
        let to = as_obj(tg)
        assert_true(json_str(to, "name", "") != "")
        let tone = json_str(to, "tone", "")
        assert_true(allowed_tones.contains(tone))
      }

      // open.key == "home" & flat primitive open.query
      let open_obj = as_obj(eo.get("open").unwrap())
      assert_eq(json_str(open_obj, "key", ""), "home")
      let q_obj = as_obj(open_obj.get("query").unwrap())
      for _, qv in q_obj {
        match qv {
          String(_) | Number(_, ..) | True | False => ()
          _ => fail("open.query values must be flat primitives")
        }
      }
      if eid.has_prefix("vehicle:") {
        saw_vehicle = true
        assert_eq(json_str(q_obj, "tab", ""), "vehicles")
        assert_true(json_str(q_obj, "vehicleId", "") != "")
      } else if eid.has_prefix("booking:") {
        saw_booking = true
        assert_true(json_str(q_obj, "tripId", "") != "")
      } else {
        fail("unexpected id prefix: \{eid}")
      }
    }
    assert_true(saw_vehicle)
    assert_true(saw_booking)

    // 4. Vehicle hit by parking spot / notes ("B2-18") & Trip hit by requestNo ("FL-2026-0002") & driver ("王师傅")
    let (r_park, b_park) = @http.get(
      "\{base}/api/unified-search?term=B2-18",
      headers=zh_admin,
    )
    assert_eq(r_park.code, 200)
    match as_obj(@json.parse(b_park.text())).get("entries") {
      Some(Array(arr)) => assert_true(arr.length() >= 1)
      _ => fail("expected hit for B2-18")
    }

    let (r_reqno, b_reqno) = @http.get(
      "\{base}/api/unified-search?term=FL-2026-0002",
      headers=en_emp,
    )
    assert_eq(r_reqno.code, 200)
    let reqno_entries = match as_obj(@json.parse(b_reqno.text())).get("entries") {
      Some(Array(arr)) => arr
      _ => fail("expected hit for FL-2026-0002")
    }
    assert_eq(reqno_entries.length(), 1)
    let reqno_e0 = as_obj(reqno_entries[0])
    assert_eq(json_str(reqno_e0, "id", ""), "booking:trip-demo-02")
    // Accept-Language: en-US should emit English tag names
    let en_tags = match reqno_e0.get("tags") {
      Some(Array(t)) => t
      _ => fail("expected tags")
    }
    assert_eq(json_str(as_obj(en_tags[0]), "name", ""), "Trip")
    assert_eq(json_str(as_obj(en_tags[1]), "name", ""), "Approved")

    // 5. Regular employee visibility parity & pagination cursor (term=FL-2026- -> exactly 5 seeded trips)
    let (r_p1, b_p1) = @http.get(
      "\{base}/api/unified-search?term=FL-2026-&limit=2&cursor=0",
      headers=en_emp,
    )
    assert_eq(r_p1.code, 200)
    let p1 = as_obj(@json.parse(b_p1.text()))
    let p1_entries = match p1.get("entries") {
      Some(Array(arr)) => arr
      _ => fail("expected p1 entries")
    }
    assert_eq(p1_entries.length(), 2)
    assert_eq(json_bool(p1, "isPaginated", false), true)
    assert_eq(json_str(p1, "cursor", ""), "2")
    let p1_id0 = json_str(as_obj(p1_entries[0]), "id", "")
    let p1_id1 = json_str(as_obj(p1_entries[1]), "id", "")

    let (r_p2, b_p2) = @http.get(
      "\{base}/api/unified-search?term=FL-2026-&limit=2&cursor=2",
      headers=en_emp,
    )
    assert_eq(r_p2.code, 200)
    let p2 = as_obj(@json.parse(b_p2.text()))
    let p2_entries = match p2.get("entries") {
      Some(Array(arr)) => arr
      _ => fail("expected p2 entries")
    }
    assert_eq(p2_entries.length(), 2)
    assert_eq(json_bool(p2, "isPaginated", false), true)
    assert_eq(json_str(p2, "cursor", ""), "4")
    let p2_id0 = json_str(as_obj(p2_entries[0]), "id", "")
    assert_true(p2_id0 != p1_id0 && p2_id0 != p1_id1)

    // Final page -> isPaginated false, cursor null
    let (r_p3, b_p3) = @http.get(
      "\{base}/api/unified-search?term=FL-2026-&limit=2&cursor=4",
      headers=en_emp,
    )
    assert_eq(r_p3.code, 200)
    let p3 = as_obj(@json.parse(b_p3.text()))
    let p3_entries = match p3.get("entries") {
      Some(Array(arr)) => arr
      _ => fail("expected p3 entries")
    }
    assert_eq(p3_entries.length(), 1)
    assert_eq(json_bool(p3, "isPaginated", true), false)
    assert_eq(p3.get("cursor"), Some(Json::null()))

    // Limit clamp (limit=0 -> 1)
    let (r_clamped, b_clamped) = @http.get(
      "\{base}/api/unified-search?term=FL-2026-&limit=0",
      headers=en_emp,
    )
    assert_eq(r_clamped.code, 200)
    match as_obj(@json.parse(b_clamped.text())).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 1)
      _ => fail("expected clamped 1 entry")
    }

    // English vehicle tag check
    let (r_veh_en, b_veh_en) = @http.get(
      "\{base}/api/unified-search?term=LSGGL82W8NA018891",
      headers=en_emp,
    )
    assert_eq(r_veh_en.code, 200)
    let veh_en_entries = match as_obj(@json.parse(b_veh_en.text())).get("entries") {
      Some(Array(arr)) => arr
      _ => fail("expected vehicle hit by VIN")
    }
    assert_eq(veh_en_entries.length(), 1)
    let veh_en0 = as_obj(veh_en_entries[0])
    assert_eq(json_str(veh_en0, "id", ""), "vehicle:veh-gl8-01")
    let veh_en_tags = match veh_en0.get("tags") {
      Some(Array(t)) => t
      _ => fail("expected vehicle tags")
    }
    assert_eq(json_str(as_obj(veh_en_tags[0]), "name", ""), "Vehicle")
    assert_eq(json_str(as_obj(veh_en_tags[1]), "name", ""), "Available")
  })
}
