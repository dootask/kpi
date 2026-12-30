///|
/// Comprehensive unit & HTTP integration tests for Visitors Management backend.

///|
async fn with_test_server(
  skip_seed~ : Bool = true,
  f : async (AppState, String) -> Unit,
) -> Unit {
  let suffix = @plugin_kit.random_hex(6)
  let base_dir = "/tmp/dootask-visitors-test-\{suffix}"
  let static_dir = "\{base_dir}/public"
  @fs.mkdir(
    "\{static_dir}/assets",
    permission=0o755,
    recursive=true,
    allow_exist=true,
  )
  @fs.write_file(
    "\{static_dir}/index.html",
    b"<!doctype html><html><body>VISITORS_SPA</body></html>",
  )
  @fs.write_file(
    "\{static_dir}/assets/app.js",
    b"console.log('visitors-plain');",
  )
  @fs.write_file(
    "\{static_dir}/assets/app.js.br",
    b"BR_PRECOMPRESSED_VISITORS",
  )
  @fs.write_file(
    "\{static_dir}/assets/app.js.gz",
    b"GZ_PRECOMPRESSED_VISITORS",
  )

  let config : AppConfig = {
    db_path: "\{base_dir}/visitors.db",
    static_dir,
    dootask_server: "http://127.0.0.1:9",
    app_id: "visitors",
    app_secret: "",
    admin_user_ids: [1],
    reception_user_ids: [2],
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
            is_reception: true,
            token: tok,
          })
        "reception-tok" =>
          Some({
            userid: 2,
            nickname: "前台小安",
            email: "frontdesk@test.local",
            avatar: "",
            is_admin: false,
            is_reception: true,
            token: tok,
          })
        "emp-tok" =>
          Some({
            userid: 10,
            nickname: "张工",
            email: "emp@test.local",
            avatar: "",
            is_admin: false,
            is_reception: false,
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
async fn http_json(
  meth : @http.RequestMethod,
  url : String,
  token~ : String = "",
  body~ : Json? = None,
) -> (Int, Json) {
  let headers : Map[@http.CaseInsensitiveString, String] = Map([])
  if token != "" {
    headers["Authorization"] = "Bearer \{token}"
  }
  let (resp, raw) = match meth {
    @http.Get => @http.get(url, headers~)
    @http.Post => {
      headers["Content-Type"] = "application/json"
      let data = match body {
        Some(j) => j.stringify()
        None => "{}"
      }
      @http.post(url, data, headers~)
    }
    @http.Put => {
      headers["Content-Type"] = "application/json"
      let data = match body {
        Some(j) => j.stringify()
        None => "{}"
      }
      @http.put(url, data, headers~)
    }
    _ => @http.get(url, headers~)
  }
  let text = raw.text() catch { _ => "" }
  let parsed = @json.parse(text) catch { _ => Json::string(text) }
  (resp.code, parsed)
}

///|
test "domain: phone mask, blacklist matching, signature validation" {
  inspect(mask_phone("13800138001"), content="138****8001")
  inspect(mask_phone("1234"), content="1234")
  inspect(normalize_phone("138-0013 8001"), content="13800138001")

  let phone_rule : BlacklistRule = {
    id: "bl_1",
    match_type: "phone",
    match_value: "13900009999",
    reason: "违规闯入",
    active: true,
    hit_count: 0,
    created_by: 1,
    created_by_name: "Admin",
    created_at: "",
    updated_at: "",
  }
  assert_true(
    match_blacklist_rule(phone_rule, "张三", "139-0000-9999", "某公司", ""),
  )
  assert_false(
    match_blacklist_rule(phone_rule, "张三", "13800138000", "某公司", ""),
  )

  let company_rule : BlacklistRule = {
    ..phone_rule,
    match_type: "company",
    match_value: "违规推销",
  }
  assert_true(
    match_blacklist_rule(company_rule, "李四", "13800138000", "某某违规推销机构", ""),
  )

  assert_true(validate_signature_data("") is Err(_))
  assert_true(validate_signature_data("data:text/html;base64,abc") is Err(_))
  assert_true(validate_signature_data(SEED_NDA_SIGNATURE_PNG) is Ok(_))
}

///|
async test "http: auth guard, seed data, invite, NDA sign, check-in notify, check-out" {
  with_test_server(skip_seed=false, (app, base_url) => {
    let notified_users : Array[Int32] = []
    app.set_notify_hook(
      Some(fn(uid, _msg) {
        notified_users.push(uid)
        true
      }),
    )

    // Health check works without auth
    let (h_code, h_json) = http_json(@http.Get, "\{base_url}/api/health")
    assert_eq(h_code, 200)
    assert_true(h_json is Object(m) && json_str(m, "status", "") == "ok")

    // Unauthenticated internal endpoint -> 401
    let (u_code, _) = http_json(@http.Get, "\{base_url}/api/visits")
    assert_eq(u_code, 401)

    // Seeded visits visible to admin
    let (l_code, l_json) = http_json(
      @http.Get,
      "\{base_url}/api/visits",
      token="admin-tok",
    )
    assert_eq(l_code, 200)
    match l_json {
      Object(m) => {
        match m.get("visits") {
          Some(Array(arr)) => assert_true(arr.length() >= 5)
          _ => fail("expected seeded visits array")
        }
      }
      _ => fail("expected object")
    }

    // Employee creates invitation & saves as frequent
    let invite_body : Map[String, Json] = Map([])
    invite_body["visitorName"] = Json::string("王海涛")
    invite_body["visitorPhone"] = Json::string("13611223344")
    invite_body["visitorCompany"] = Json::string("星云数科")
    invite_body["purpose"] = Json::string("合作签约洽谈")
    invite_body["expectedAt"] = Json::string("\{today_date_str()}T14:00")
    invite_body["companionCount"] = Json::number(2.0)
    invite_body["plateNumber"] = Json::string("粤B·12345")
    invite_body["requireNda"] = Json::boolean(true)
    invite_body["saveAsFrequent"] = Json::boolean(true)
    let (c_code, c_json) = http_json(
      @http.Post,
      "\{base_url}/api/visits",
      token="emp-tok",
      body=Some(Json::object(invite_body)),
    )
    assert_eq(c_code, 201)
    let (visit_id, pass_code, pass_token) = match c_json {
      Object(m) =>
        match m.get("visit") {
          Some(Object(v)) =>
            (
              json_str(v, "id", ""),
              json_str(v, "passCode", ""),
              json_str(v, "passToken", ""),
            )
          _ => ("", "", "")
        }
      _ => ("", "", "")
    }
    assert_true(visit_id != "")
    assert_eq(pass_code.length(), 8)
    assert_true(pass_token != "")

    // Front desk looks up by pass code
    let (lk_code, lk_json) = http_json(
      @http.Get,
      "\{base_url}/api/checkin/lookup?q=\{pass_code}",
      token="reception-tok",
    )
    assert_eq(lk_code, 200)
    match lk_json {
      Object(m) =>
        match m.get("matches") {
          Some(Array(arr)) => assert_eq(arr.length(), 1)
          _ => fail("expected 1 match")
        }
      _ => fail("expected object")
    }

    // Check-in blocked before NDA signature
    let (ci_fail_code, ci_fail_json) = http_json(
      @http.Post,
      "\{base_url}/api/visits/\{visit_id}/checkin",
      token="reception-tok",
      body=Some(Json::object(Map([]))),
    )
    assert_eq(ci_fail_code, 400)
    assert_true(
      ci_fail_json is Object(m) && json_str(m, "code", "") == "NDA_REQUIRED",
    )

    // Visitor signs NDA on public pass page without login
    let nda_body : Map[String, Json] = Map([])
    nda_body["signerName"] = Json::string("王海涛")
    nda_body["signatureData"] = Json::string(SEED_NDA_SIGNATURE_PNG)
    let (sig_code, sig_json) = http_json(
      @http.Post,
      "\{base_url}/api/public/pass/\{pass_token}/sign-nda",
      body=Some(Json::object(nda_body)),
    )
    assert_eq(sig_code, 200)
    assert_true(
      sig_json is Object(m) &&
      m.get("visit") is Some(Object(v)) &&
      json_bool(v, "ndaSigned", false),
    )

    // Now reception checks in visitor -> notifies host userid 10
    let (ci_code, ci_json) = http_json(
      @http.Post,
      "\{base_url}/api/visits/\{visit_id}/checkin",
      token="reception-tok",
      body=Some(Json::object(Map([]))),
    )
    assert_eq(ci_code, 200)
    assert_true(
      ci_json is Object(m) && json_bool(m, "notified", false),
    )
    assert_true(notified_users.contains(10))

    // Reception checks out visitor
    let (co_code, co_json) = http_json(
      @http.Post,
      "\{base_url}/api/visits/\{visit_id}/checkout",
      token="reception-tok",
      body=Some(Json::object(Map([]))),
    )
    assert_eq(co_code, 200)
    assert_true(
      co_json is Object(m) &&
      m.get("visit") is Some(Object(v)) &&
      json_str(v, "status", "") == "checked_out",
    )
  })
}

///|
async test "http: public registration, approval workflow, and 3-stage blacklist interception" {
  with_test_server(skip_seed=true, (app, base_url) => {
    app.set_notify_hook(Some(fn(_uid, _msg) { true }))

    // Admin adds a blacklist rule for phone 13999998888
    let bl_body : Map[String, Json] = Map([])
    bl_body["matchType"] = Json::string("phone")
    bl_body["matchValue"] = Json::string("13999998888")
    bl_body["reason"] = Json::string("历史安全违规")
    let (bl_code, _) = http_json(
      @http.Post,
      "\{base_url}/api/blacklist",
      token="admin-tok",
      body=Some(Json::object(bl_body)),
    )
    assert_eq(bl_code, 201)

    // Stage 1: Employee invite blocked by blacklist
    let bad_invite : Map[String, Json] = Map([])
    bad_invite["visitorName"] = Json::string("测试黑名单")
    bad_invite["visitorPhone"] = Json::string("13999998888")
    bad_invite["expectedAt"] = Json::string("\{today_date_str()}T10:00")
    let (bi_code, bi_json) = http_json(
      @http.Post,
      "\{base_url}/api/visits",
      token="emp-tok",
      body=Some(Json::object(bad_invite)),
    )
    assert_eq(bi_code, 403)
    assert_true(
      bi_json is Object(m) && json_str(m, "code", "") == "BLACKLIST_BLOCKED",
    )

    // Stage 2: Public registration blocked by blacklist
    let bad_pub : Map[String, Json] = Map([])
    bad_pub["visitorName"] = Json::string("外部黑名单")
    bad_pub["visitorPhone"] = Json::string("13999998888")
    bad_pub["hostName"] = Json::string("管理员")
    bad_pub["expectedAt"] = Json::string("\{today_date_str()}T11:00")
    let (bp_code, bp_json) = http_json(
      @http.Post,
      "\{base_url}/api/public/register",
      body=Some(Json::object(bad_pub)),
    )
    assert_eq(bp_code, 403)
    assert_true(
      bp_json is Object(m) && json_str(m, "code", "") == "BLACKLIST_BLOCKED",
    )

    // Normal public registration -> pending (passCode hidden until approved)
    let ok_pub : Map[String, Json] = Map([])
    ok_pub["visitorName"] = Json::string("陈思远")
    ok_pub["visitorPhone"] = Json::string("13700001111")
    ok_pub["visitorCompany"] = Json::string("清风咨询")
    ok_pub["purpose"] = Json::string("商务拜访")
    ok_pub["hostUserid"] = Json::number(1.0)
    ok_pub["hostName"] = Json::string("管理员")
    ok_pub["expectedAt"] = Json::string("\{today_date_str()}T15:30")
    let (p_code, p_json) = http_json(
      @http.Post,
      "\{base_url}/api/public/register",
      body=Some(Json::object(ok_pub)),
    )
    assert_eq(p_code, 201)
    let (pub_id, pub_token, init_pass_code) = match p_json {
      Object(m) =>
        match m.get("visit") {
          Some(Object(v)) =>
            (
              json_str(v, "id", ""),
              json_str(v, "passToken", ""),
              json_str(v, "passCode", ""),
            )
          _ => ("", "", "")
        }
      _ => ("", "", "")
    }
    assert_true(pub_id != "")
    assert_eq(init_pass_code, "")

    // Admin approves -> passCode now visible on public pass endpoint
    let (ap_code, _) = http_json(
      @http.Post,
      "\{base_url}/api/visits/\{pub_id}/approve",
      token="admin-tok",
      body=Some(Json::object(Map([]))),
    )
    assert_eq(ap_code, 200)

    let (gp_code, gp_json) = http_json(
      @http.Get,
      "\{base_url}/api/public/pass/\{pub_token}",
    )
    assert_eq(gp_code, 200)
    assert_true(
      gp_json is Object(m) &&
      m.get("visit") is Some(Object(v)) &&
      json_str(v, "passCode", "").length() == 8,
    )

    // Stage 3: Now blacklist 陈思远's company and attempt gate check-in -> 403 blocked!
    let bl2 : Map[String, Json] = Map([])
    bl2["matchType"] = Json::string("company")
    bl2["matchValue"] = Json::string("清风咨询")
    bl2["reason"] = Json::string("临时禁入")
    let (bl2_code, _) = http_json(
      @http.Post,
      "\{base_url}/api/blacklist",
      token="admin-tok",
      body=Some(Json::object(bl2)),
    )
    assert_eq(bl2_code, 201)

    let ci_body : Map[String, Json] = Map([])
    ci_body["skipNdaCheck"] = Json::boolean(true)
    let (gate_code, gate_json) = http_json(
      @http.Post,
      "\{base_url}/api/visits/\{pub_id}/checkin",
      token="reception-tok",
      body=Some(Json::object(ci_body)),
    )
    assert_eq(gate_code, 403)
    assert_true(
      gate_json is Object(m) && json_str(m, "code", "") == "BLACKLIST_BLOCKED",
    )

    // Verify all 3 intercept logs were recorded
    let (logs_code, logs_json) = http_json(
      @http.Get,
      "\{base_url}/api/blacklist",
      token="admin-tok",
    )
    assert_eq(logs_code, 200)
    match logs_json {
      Object(m) =>
        match m.get("logs") {
          Some(Array(arr)) => assert_eq(arr.length(), 3)
          _ => fail("expected 3 blacklist intercept logs")
        }
      _ => fail("expected object")
    }
  })
}

///|
async test "http: static SPA fallback, missing asset 404, and br/gz negotiation" {
  with_test_server(skip_seed=true, (_app, base_url) => {
    let (spa_resp, spa_body) = @http.get("\{base_url}/public/register")
    assert_eq(spa_resp.code, 200)
    assert_true((spa_body.text() catch { _ => "" }).contains("VISITORS_SPA"))

    let (miss_resp, _) = @http.get("\{base_url}/assets/not-found.js")
    assert_eq(miss_resp.code, 404)

    let br_headers : Map[@http.CaseInsensitiveString, String] = Map([])
    br_headers["Accept-Encoding"] = "br, gzip"
    let (br_resp, br_body) = @http.get(
      "\{base_url}/assets/app.js",
      headers=br_headers,
    )
    assert_eq(br_resp.code, 200)
    assert_eq(br_body.text() catch { _ => "" }, "BR_PRECOMPRESSED_VISITORS")

    let gz_headers : Map[@http.CaseInsensitiveString, String] = Map([])
    gz_headers["Accept-Encoding"] = "gzip"
    let (gz_resp, gz_body) = @http.get(
      "\{base_url}/assets/app.js",
      headers=gz_headers,
    )
    assert_eq(gz_resp.code, 200)
    assert_eq(gz_body.text() catch { _ => "" }, "GZ_PRECOMPRESSED_VISITORS")

    // Kiosk SPA route also serves index.html
    let (kiosk_resp, kiosk_body) = @http.get("\{base_url}/public/kiosk")
    assert_eq(kiosk_resp.code, 200)
    assert_true((kiosk_body.text() catch { _ => "" }).contains("VISITORS_SPA"))
  })
}

///|
async test "http: group companions blacklist check, per-member check-in, and parking conflict/release" {
  with_test_server(skip_seed=false, (app, base_url) => {
    app.set_notify_hook(Some(fn(_uid, _msg) { true }))

    // Add blacklist rule for a companion phone
    let bl_body : Map[String, Json] = Map([])
    bl_body["matchType"] = Json::string("phone")
    bl_body["matchValue"] = Json::string("13888887777")
    bl_body["reason"] = Json::string("随行黑名单测试")
    let (bl_code, _) = http_json(
      @http.Post,
      "\{base_url}/api/blacklist",
      token="admin-tok",
      body=Some(Json::object(bl_body)),
    )
    assert_eq(bl_code, 201)

    // Attempt group invite where a companion hits blacklist -> 403
    let bad_comp : Map[String, Json] = Map([])
    bad_comp["name"] = Json::string("黑名单随行")
    bad_comp["phone"] = Json::string("13888887777")
    let bad_group : Map[String, Json] = Map([])
    bad_group["visitorName"] = Json::string("正常主访客")
    bad_group["visitorPhone"] = Json::string("13812345678")
    bad_group["expectedAt"] = Json::string("\{today_date_str()}T14:00")
    bad_group["companions"] = Json::array([Json::object(bad_comp)])
    let (bg_code, bg_json) = http_json(
      @http.Post,
      "\{base_url}/api/visits",
      token="emp-tok",
      body=Some(Json::object(bad_group)),
    )
    assert_eq(bg_code, 403)
    assert_true(
      bg_json is Object(m) && json_str(m, "code", "") == "BLACKLIST_BLOCKED",
    )

    // Create valid group visit with 2 companions & assign available parking spot pk_b1_05
    let c1 : Map[String, Json] = Map([])
    c1["name"] = Json::string("随行甲")
    c1["phone"] = Json::string("13500001111")
    c1["idNo"] = Json::string("1234")
    let c2 : Map[String, Json] = Map([])
    c2["name"] = Json::string("随行乙")
    c2["phone"] = Json::string("13500002222")
    let good_group : Map[String, Json] = Map([])
    good_group["visitorName"] = Json::string("团体领队")
    good_group["visitorPhone"] = Json::string("13500000000")
    good_group["visitorCompany"] = Json::string("星河科技集团")
    good_group["expectedAt"] = Json::string("\{today_date_str()}T15:00")
    good_group["plateNumber"] = Json::string("浙A·88888")
    good_group["parkingSpotId"] = Json::string("pk_b1_05")
    good_group["requireNda"] = Json::boolean(false)
    good_group["companions"] = Json::array([Json::object(c1), Json::object(c2)])
    let (gg_code, gg_json) = http_json(
      @http.Post,
      "\{base_url}/api/visits",
      token="emp-tok",
      body=Some(Json::object(good_group)),
    )
    assert_eq(gg_code, 201)
    let (vid, cid1, cid2) = match gg_json {
      Object(m) =>
        match m.get("visit") {
          Some(Object(v)) => {
            assert_eq(json_int(v, "companionCount", 0), 3)
            assert_eq(json_str(v, "parkingSpotCode", ""), "B1-访客05")
            let ids : Array[String] = []
            if v.get("companions") is Some(Array(arr)) {
              for item in arr {
                if item is Object(cm) {
                  ids.push(json_str(cm, "id", ""))
                }
              }
            }
            (
              json_str(v, "id", ""),
              if ids.length() > 0 { ids[0] } else { "" },
              if ids.length() > 1 { ids[1] } else { "" },
            )
          }
          _ => ("", "", "")
        }
      _ => ("", "", "")
    }
    assert_true(vid != "" && cid1 != "" && cid2 != "")

    // Attempt to assign already-occupied spot pk_b1_05 to another visit -> 409 conflict
    let conflict_body : Map[String, Json] = Map([])
    conflict_body["visitorName"] = Json::string("抢车位访客")
    conflict_body["visitorPhone"] = Json::string("13500009999")
    conflict_body["expectedAt"] = Json::string("\{today_date_str()}T16:00")
    conflict_body["plateNumber"] = Json::string("浙A·99999")
    conflict_body["parkingSpotId"] = Json::string("pk_b1_05")
    let (cf_code, cf_json) = http_json(
      @http.Post,
      "\{base_url}/api/visits",
      token="emp-tok",
      body=Some(Json::object(conflict_body)),
    )
    assert_eq(cf_code, 409)
    assert_true(
      cf_json is Object(m) && json_str(m, "code", "") == "PARKING_SPOT_CONFLICT",
    )

    // Check in primary only (checkInAllCompanions = false)
    let ci_primary : Map[String, Json] = Map([])
    ci_primary["checkInAllCompanions"] = Json::boolean(false)
    let (cip_code, cip_json) = http_json(
      @http.Post,
      "\{base_url}/api/visits/\{vid}/checkin",
      token="reception-tok",
      body=Some(Json::object(ci_primary)),
    )
    assert_eq(cip_code, 200)
    match cip_json {
      Object(m) =>
        if m.get("visit") is Some(Object(v)) &&
          v.get("companions") is Some(Array(arr)) {
          for item in arr {
            if item is Object(cm) {
              assert_eq(json_str(cm, "status", ""), "expected")
            }
          }
        }
      _ => fail("expected visit object")
    }

    // Per-member companion check-in for cid1
    let (mc_code, mc_json) = http_json(
      @http.Post,
      "\{base_url}/api/visits/\{vid}/companions/\{cid1}/checkin",
      token="reception-tok",
      body=Some(Json::object(Map([]))),
    )
    assert_eq(mc_code, 200)
    let mut cid1_in = false
    if mc_json is Object(m) &&
      m.get("visit") is Some(Object(v)) &&
      v.get("companions") is Some(Array(arr)) {
      for item in arr {
        if item is Object(cm) &&
          json_str(cm, "id", "") == cid1 &&
          json_str(cm, "status", "") == "checked_in" {
          cid1_in = true
        }
      }
    }
    assert_true(cid1_in)

    // Checkout visit -> automatically releases parking spot pk_b1_05!
    let (co_code, _) = http_json(
      @http.Post,
      "\{base_url}/api/visits/\{vid}/checkout",
      token="reception-tok",
      body=Some(Json::object(Map([]))),
    )
    assert_eq(co_code, 200)

    let (pk_code, pk_json) = http_json(
      @http.Get,
      "\{base_url}/api/parking",
      token="reception-tok",
    )
    assert_eq(pk_code, 200)
    let mut spot_freed = false
    if pk_json is Object(m) && m.get("spots") is Some(Array(arr)) {
      for item in arr {
        if item is Object(sm) &&
          json_str(sm, "id", "") == "pk_b1_05" &&
          json_str(sm, "status", "") == "available" {
          spot_freed = true
        }
      }
    }
    assert_true(spot_freed)
  })
}

///|
async test "http: overstay detection and idempotent alert deduplication" {
  with_test_server(skip_seed=false, (app, base_url) => {
    let notified : Array[Int32] = []
    app.set_notify_hook(
      Some(fn(uid, _msg) {
        notified.push(uid)
        true
      }),
    )

    // Seeded DB has vis_seed_overstay_01 checked in 6 hours ago (> 4h default)
    let (ov_code, ov_json) = http_json(
      @http.Get,
      "\{base_url}/api/overstays",
      token="reception-tok",
    )
    assert_eq(ov_code, 200)
    match ov_json {
      Object(m) => assert_true(json_int(m, "count", 0) >= 1)
      _ => fail("expected overstays object")
    }

    // First manual overstay check sends alerts to host + staff
    let (chk1_code, chk1_json) = http_json(
      @http.Post,
      "\{base_url}/api/overstays/check",
      token="reception-tok",
      body=Some(Json::object(Map([]))),
    )
    assert_eq(chk1_code, 200)
    match chk1_json {
      Object(m) => {
        assert_true(json_int(m, "alertedCount", 0) >= 1)
        assert_eq(json_int(m, "skippedCount", -1), 0)
      }
      _ => fail("expected check response")
    }
    let first_notified_len = notified.length()
    assert_true(first_notified_len >= 1)

    // Second manual check is idempotent: skips already-alerted visit, no duplicate alerts!
    let (chk2_code, chk2_json) = http_json(
      @http.Post,
      "\{base_url}/api/overstays/check",
      token="reception-tok",
      body=Some(Json::object(Map([]))),
    )
    assert_eq(chk2_code, 200)
    match chk2_json {
      Object(m) => {
        assert_eq(json_int(m, "alertedCount", -1), 0)
        assert_true(json_int(m, "skippedCount", 0) >= 1)
      }
      _ => fail("expected second check response")
    }
    assert_eq(notified.length(), first_notified_len)
  })
}

///|
async test "http: kiosk self-registration with NDA, group companions, blacklist, and analytics" {
  with_test_server(skip_seed=false, (app, base_url) => {
    let notified : Array[Int32] = []
    app.set_notify_hook(
      Some(fn(uid, _msg) {
        notified.push(uid)
        true
      }),
    )

    // Kiosk registration requires NDA when defaultRequireNda is true
    let no_nda : Map[String, Json] = Map([])
    no_nda["visitorName"] = Json::string("自助访客甲")
    no_nda["visitorPhone"] = Json::string("13700112233")
    no_nda["hostUserid"] = Json::number(1.0)
    no_nda["hostName"] = Json::string("陈明远")
    let (nn_code, nn_json) = http_json(
      @http.Post,
      "\{base_url}/api/public/kiosk/register",
      body=Some(Json::object(no_nda)),
    )
    assert_eq(nn_code, 400)
    assert_true(
      nn_json is Object(m) && json_str(m, "code", "") == "NDA_REQUIRED",
    )

    // Kiosk registration blocked by seeded blacklist phone 13900009999
    let bl_kiosk : Map[String, Json] = Map([])
    bl_kiosk["visitorName"] = Json::string("自助黑名单")
    bl_kiosk["visitorPhone"] = Json::string("13900009999")
    bl_kiosk["hostUserid"] = Json::number(1.0)
    bl_kiosk["signatureData"] = Json::string(SEED_NDA_SIGNATURE_PNG)
    let (bk_code, bk_json) = http_json(
      @http.Post,
      "\{base_url}/api/public/kiosk/register",
      body=Some(Json::object(bl_kiosk)),
    )
    assert_eq(bk_code, 403)
    assert_true(
      bk_json is Object(m) && json_str(m, "code", "") == "BLACKLIST_BLOCKED",
    )

    // Valid Kiosk submission with companion + NDA -> auto-approved with passCode & host notified
    let comp : Map[String, Json] = Map([])
    comp["name"] = Json::string("随行助理")
    comp["phone"] = Json::string("13700112234")
    let ok_kiosk : Map[String, Json] = Map([])
    ok_kiosk["visitorName"] = Json::string("自助访客乙")
    ok_kiosk["visitorPhone"] = Json::string("13700112235")
    ok_kiosk["visitorCompany"] = Json::string("未来创新实验室")
    ok_kiosk["plateNumber"] = Json::string("粤A·K2026")
    ok_kiosk["hostUserid"] = Json::number(1.0)
    ok_kiosk["hostName"] = Json::string("陈明远")
    ok_kiosk["companions"] = Json::array([Json::object(comp)])
    ok_kiosk["signatureData"] = Json::string(SEED_NDA_SIGNATURE_PNG)
    let (ok_code, ok_json) = http_json(
      @http.Post,
      "\{base_url}/api/public/kiosk/register",
      body=Some(Json::object(ok_kiosk)),
    )
    assert_eq(ok_code, 201)
    match ok_json {
      Object(m) =>
        match m.get("visit") {
          Some(Object(v)) => {
            assert_eq(json_str(v, "status", ""), "approved")
            assert_eq(json_str(v, "passCode", "").length(), 8)
            assert_true(json_bool(v, "ndaSigned", false))
            assert_eq(json_int(v, "companionCount", 0), 2)
          }
          _ => fail("expected kiosk visit object")
        }
      _ => fail("expected object")
    }
    assert_true(notified.contains(1))

    // Analytics endpoint returns 14-day trend, top companies, NDA stats, stay stats, parking stats
    let (an_code, an_json) = http_json(
      @http.Get,
      "\{base_url}/api/analytics?days=14",
      token="admin-tok",
    )
    assert_eq(an_code, 200)
    match an_json {
      Object(m) =>
        match m.get("analytics") {
          Some(Object(a)) => {
            assert_eq(json_int(a, "days", 0), 14)
            assert_true(json_int(a, "totalVisits", 0) >= 10)
            match a.get("dailyTrend") {
              Some(Array(trend)) => assert_eq(trend.length(), 14)
              _ => fail("expected 14-day dailyTrend")
            }
            match a.get("topCompanies") {
              Some(Array(top)) => assert_true(top.length() >= 3)
              _ => fail("expected topCompanies")
            }
            assert_true(a.get("ndaStats") is Some(Object(_)))
            assert_true(a.get("stayStats") is Some(Object(_)))
            assert_true(a.get("parkingStats") is Some(Object(_)))
          }
          _ => fail("expected analytics object")
        }
      _ => fail("expected object")
    }
  })
}

///|
async test "db: seamless idempotent migration from legacy 0.1.0 schema preserves existing data" {
  let suffix = @plugin_kit.random_hex(6)
  let base_dir = "/tmp/dootask-visitors-mig-\{suffix}"
  @fs.mkdir(base_dir, permission=0o755, recursive=true, allow_exist=true)
  let db_path = "\{base_dir}/visitors.db"

  // Create a legacy 0.1.0 database WITHOUT parking_spot_id / overstay columns or new tables
  let legacy_conn = @sqlite3.Connection::open(db_path)
  let legacy_sql =
    #|CREATE TABLE visits (
    #|  id TEXT PRIMARY KEY,
    #|  pass_token TEXT NOT NULL UNIQUE,
    #|  pass_code TEXT NOT NULL UNIQUE,
    #|  source TEXT NOT NULL DEFAULT 'invite',
    #|  status TEXT NOT NULL DEFAULT 'approved',
    #|  visitor_name TEXT NOT NULL,
    #|  visitor_phone TEXT NOT NULL,
    #|  visitor_company TEXT NOT NULL DEFAULT '',
    #|  visitor_id_no TEXT NOT NULL DEFAULT '',
    #|  purpose TEXT NOT NULL DEFAULT '',
    #|  expected_at TEXT NOT NULL,
    #|  expected_end_at TEXT NOT NULL DEFAULT '',
    #|  companion_count INTEGER NOT NULL DEFAULT 1,
    #|  plate_number TEXT NOT NULL DEFAULT '',
    #|  belongings TEXT NOT NULL DEFAULT '',
    #|  reception_location TEXT NOT NULL DEFAULT '',
    #|  host_userid INTEGER NOT NULL DEFAULT 0,
    #|  host_name TEXT NOT NULL DEFAULT '',
    #|  host_dept TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_by_name TEXT NOT NULL DEFAULT '',
    #|  approved_by INTEGER,
    #|  approved_by_name TEXT NOT NULL DEFAULT '',
    #|  approved_at TEXT,
    #|  reject_reason TEXT NOT NULL DEFAULT '',
    #|  require_nda INTEGER NOT NULL DEFAULT 1,
    #|  nda_signed INTEGER NOT NULL DEFAULT 0,
    #|  nda_signed_at TEXT,
    #|  nda_signer_name TEXT NOT NULL DEFAULT '',
    #|  nda_signature_data TEXT NOT NULL DEFAULT '',
    #|  nda_version TEXT NOT NULL DEFAULT '1.0',
    #|  checked_in_at TEXT,
    #|  checked_in_by INTEGER,
    #|  checked_in_by_name TEXT NOT NULL DEFAULT '',
    #|  checked_out_at TEXT,
    #|  checked_out_by INTEGER,
    #|  checked_out_by_name TEXT NOT NULL DEFAULT '',
    #|  arrival_notified INTEGER NOT NULL DEFAULT 0,
    #|  arrival_notified_at TEXT,
    #|  arrival_notify_status TEXT NOT NULL DEFAULT '',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|INSERT INTO visits (id, pass_token, pass_code, visitor_name, visitor_phone, visitor_company, expected_at, created_at, updated_at)
    #|VALUES ('vis_legacy_001', 'legacytok001', 'V1112223', '老库留存访客', '13911112222', '旧版留存公司', '2026-12-28T10:00', '2026-12-28T09:00:00Z', '2026-12-28T09:00:00Z');
  let mut rem : StringView = legacy_sql[:]
  while true {
    match legacy_conn.prepare_next(rem) {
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
  legacy_conn.close()

  // Open upgraded Store with skip_seed=false -> must migrate columns, preserve legacy row, and backfill v2 demo data
  let store = Store::open(db_path, skip_seed=false)
  defer store.close()

  // Existing row preserved intact
  match store.get_visit("vis_legacy_001") {
    Some(v) => {
      assert_eq(v.visitor_name, "老库留存访客")
      assert_eq(v.pass_code, "V1112223")
    }
    None => fail("legacy visit row was lost during migration!")
  }

  // Default 8 parking spots created
  let spots = store.list_parking_spots()
  assert_eq(spots.length(), 8)

  // Overstay & group demo records backfilled idempotently
  assert_true(store.get_visit("vis_seed_overstay_01") is Some(_))
  assert_true(store.get_visit("vis_seed_group_01") is Some(_))

  // Re-opening Store a second time is completely idempotent
  let store2 = Store::open(db_path, skip_seed=false)
  defer store2.close()
  assert_eq(store2.list_parking_spots().length(), 8)
  assert_true(store2.get_visit("vis_legacy_001") is Some(_))
}
