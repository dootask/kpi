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
fn test_admin() -> @inspect_server.AuthUser {
  {
    userid: 1,
    nickname: "巡检管理员",
    email: "admin@dootask.local",
    avatar: "",
    is_admin: true,
    token: "admin-token",
  }
}

///|
fn test_member() -> @inspect_server.AuthUser {
  {
    userid: 20,
    nickname: "设备维保员",
    email: "tech@dootask.local",
    avatar: "",
    is_admin: false,
    token: "member-token",
  }
}

///|
fn minimal_png_bytes() -> Bytes {
  // Valid 1x1 PNG header + signature + IHDR + IDAT + IEND
  b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0\x00\x00\x03\x01\x01\x00\x18\xdd\x8d\xb0\x00\x00\x00\x00IEND\xaeB`\x82"
}

///|
fn build_multipart_photo(
  boundary : String,
  filename : String,
  content_type : String,
  payload : Bytes,
  verify_code~ : String = "",
) -> Bytes {
  let parts : Array[Byte] = []
  let push_str = (s : String) => {
    let b = @utf8.encode(s)
    for i in 0..<b.length() {
      parts.push(b[i])
    }
  }
  if verify_code != "" {
    push_str("--\{boundary}\r\n")
    push_str("Content-Disposition: form-data; name=\"verifyCode\"\r\n\r\n")
    push_str("\{verify_code}\r\n")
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
async fn with_test_server(
  skip_seed~ : Bool = false,
  run : async (
    @inspect_server.AppState,
    String,
    Array[(Int32, String)],
    Array[(Int32, String)],
    Map[Int32, Int32],
  ) -> Unit,
) -> Unit {
  let tmp = @fs.tmpdir(prefix="inspect_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })

  let sdir = "\{tmp}/public"
  let udir = "\{tmp}/uploads"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir("\{sdir}/assets", permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(udir, permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file(
    "\{sdir}/index.html",
    "<!doctype html><html><body>Inspect SPA</body></html>",
  )
  @fs.write_file("\{sdir}/assets/main.js", "console.log('inspect');")
  @fs.write_file("\{sdir}/assets/main.js.br", "BROTLI_INSPECT_PAYLOAD")
  @fs.write_file(
    "\{sdir}/assets/main.js.gz",
    b"\x1f\x8b\x08\x00\x00\x00\x00\x00\x00\x03\x4b\xce\xcf\x2b\xce\xcf\x49\xd5\xcb\xc9\x4f\xd7\x50\x4f\xce\xcf\x2b\x29\x4a\x4c\x2e\x29\x56\xd7\xb4\x06\x00\x1b\x8a\xc4\xa0\x19\x00\x00\x00",
  )

  let config : @inspect_server.AppConfig = {
    db_path: "\{tmp}/inspect.db",
    uploads_dir: udir,
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "inspect",
    app_secret: "",
    admin_user_ids: [1],
    default_alert_dialog_id: 888,
    skip_seed,
    dev_bypass_auth: false,
    version: "0.1.0",
  }
  let app = @inspect_server.AppState::init(config)
  defer app.close()

  let user_alerts : Array[(Int32, String)] = []
  let group_alerts : Array[(Int32, String)] = []
  let badges : Map[Int32, Int32] = Map([])
  app.set_auth_hook(
    Some(tok => {
      if tok == "admin-token" {
        Some(test_admin())
      } else if tok == "member-token" {
        Some(test_member())
      } else {
        None
      }
    }),
  )
  app.set_notify_hook(
    Some((uid, text) => {
      user_alerts.push((uid, text))
      true
    }),
  )
  app.set_group_notify_hook(
    Some((did, text) => {
      group_alerts.push((did, text))
      true
    }),
  )
  app.set_badge_hook(Some((uid, cnt) => { badges[uid] = cnt }))

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  defer srv.close()
  let base_url = "http://127.0.0.1:\{srv.addr.port()}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))
    run(app, base_url, user_alerts, group_alerts, badges)
  })
}

///|
/// Unit test 1: Numeric threshold auto-abnormal & previous reading delta calculation.
test "domain: numeric threshold auto-abnormal and delta calculation" {
  let tpl : @inspect_server.ChecklistTemplate = {
    id: "tpl_t",
    name: "机房温湿度测试",
    category: "机房",
    description: "",
    items: [
      {
        id: "temp",
        label: "机房温度",
        item_type: "number",
        required: true,
        min_value: Some(18.0),
        max_value: Some(26.0),
        unit: "℃",
        hint: "",
      },
      {
        id: "ups",
        label: "UPS状态",
        item_type: "status",
        required: true,
        min_value: None,
        max_value: None,
        unit: "",
        hint: "",
      },
    ],
    require_photo_on_abnormal: true,
    force_camera: false,
    created_by: 1,
    created_at: "",
    updated_at: "",
  }
  let prev : Map[String, Double] = Map([])
  prev["temp"] = 22.5

  // Normal reading within [18, 26]
  let ok_res = @inspect_server.evaluate_inspection_answers(
    tpl,
    [
      { item_id: "temp", value: "23.8", status: None, note: "" },
      { item_id: "ups", value: "normal", status: None, note: "" },
    ],
    prev,
    0,
  )
  assert_eq(ok_res.result, "normal")
  assert_eq(ok_res.abnormal_count, 0)
  assert_eq(ok_res.answers[0].delta, Some(1.3))
  assert_eq(ok_res.answers[0].prev_numeric_value, Some(22.5))

  // Exceeding 26℃ without photo -> rejected because require_photo_on_abnormal=true
  let mut photo_blocked = false
  try {
    let _ = @inspect_server.evaluate_inspection_answers(
      tpl,
      [
        { item_id: "temp", value: "28.4", status: None, note: "" },
        { item_id: "ups", value: "normal", status: None, note: "" },
      ],
      prev,
      0,
    )
  } catch {
    @plugin_kit.BadRequest(code, _) =>
      if code == "PHOTO_REQUIRED_ON_ABNORMAL" {
        photo_blocked = true
      }
    _ => ()
  }
  assert_true(photo_blocked)

  // Exceeding 26℃ WITH 1 photo -> auto-flagged abnormal with delta +5.9
  let ab_res = @inspect_server.evaluate_inspection_answers(
    tpl,
    [
      { item_id: "temp", value: "28.4", status: None, note: "" },
      { item_id: "ups", value: "normal", status: None, note: "" },
    ],
    prev,
    1,
  )
  assert_eq(ab_res.result, "abnormal")
  assert_eq(ab_res.abnormal_count, 1)
  assert_eq(ab_res.answers[0].status, "abnormal")
  assert_eq(ab_res.answers[0].delta, Some(5.9))
  assert_true(ab_res.summary.contains("28.4℃"))
}

///|
/// Unit test 2: Overdue detection across daily / weekly / monthly frequencies and cooldown math.
test "domain: overdue detection and cooldown window" {
  let h1 = 3_600_000L
  let now = 1_770_000_000_000L
  // Daily: 23h ago -> not overdue; 26h ago -> overdue (2h)
  let (ov1, _) = @inspect_server.compute_overdue_status(
    true,
    "daily",
    now - 23L * h1,
    now - 48L * h1,
    now,
  )
  assert_false(ov1)
  let (ov2, hrs2) = @inspect_server.compute_overdue_status(
    true,
    "daily",
    now - 26L * h1,
    now - 48L * h1,
    now,
  )
  assert_true(ov2)
  assert_eq(hrs2, 2)

  // Weekly: 6d ago -> ok; 8d ago -> overdue
  let (ov3, _) = @inspect_server.compute_overdue_status(
    true,
    "weekly",
    now - 6L * 24L * h1,
    now - 10L * 24L * h1,
    now,
  )
  assert_false(ov3)
  let (ov4, _) = @inspect_server.compute_overdue_status(
    true,
    "weekly",
    now - 8L * 24L * h1,
    now - 10L * 24L * h1,
    now,
  )
  assert_true(ov4)

  // Inactive point is never overdue
  let (ov5, _) = @inspect_server.compute_overdue_status(
    false,
    "daily",
    now - 100L * h1,
    now - 200L * h1,
    now,
  )
  assert_false(ov5)

  // Cooldown: 10 minutes window, last check 4 minutes ago -> 360 seconds remaining
  assert_eq(
    @inspect_server.check_cooldown_remaining_sec(10, now - 4L * 60_000L, now),
    Some(360),
  )
  assert_eq(
    @inspect_server.check_cooldown_remaining_sec(10, now - 11L * 60_000L, now),
    None,
  )
}

///|
/// Unit test 3: Abnormal ticket rectification & review state machine + safe task HTML + photo XSS guard.
test "domain: ticket workflow transitions, safe HTML, and photo upload guard" {
  assert_true(
    @inspect_server.validate_ticket_transition("pending", "in_progress", false)
    is Ok("in_progress"),
  )
  assert_true(
    @inspect_server.validate_ticket_transition(
      "in_progress",
      "pending_review",
      false,
    )
    is Ok("pending_review"),
  )
  assert_true(
    @inspect_server.validate_ticket_transition("pending_review", "closed", false)
    is Ok("closed"),
  )
  // Cannot jump straight from pending -> closed without rectification/review
  assert_true(
    @inspect_server.validate_ticket_transition("pending", "closed", true)
    is Err(_),
  )
  // Reopen closed only allowed for admin
  assert_true(
    @inspect_server.validate_ticket_transition("closed", "in_progress", false)
    is Err(_),
  )
  assert_true(
    @inspect_server.validate_ticket_transition("closed", "in_progress", true)
    is Ok("in_progress"),
  )

  // Safe task HTML escapes script tags into <p> paragraphs
  let html = @inspect_server.plain_text_to_safe_task_html(
    "第一行 <script>alert(1)</script>\n\n第二行 & \"ok\"",
  )
  assert_eq(
    html,
    "<p>第一行 &lt;script&gt;alert(1)&lt;/script&gt;</p><p><br></p><p>第二行 &amp; &quot;ok&quot;</p>",
  )

  // Photo upload guard rejects SVG & HTML and accepts real PNG
  let svg_data = @utf8.encode(
    "<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>",
  )
  assert_true(
    @inspect_server.validate_photo_upload("xss.svg", "image/svg+xml", svg_data)
    is Err(_),
  )
  let html_data = @utf8.encode("<html><body><script>evil()</script></body></html>")
  assert_true(
    @inspect_server.validate_photo_upload("evil.html", "text/html", html_data)
    is Err(_),
  )
  // Spoofed PNG extension with HTML payload must also be rejected
  assert_true(
    @inspect_server.validate_photo_upload("fake.png", "image/png", html_data)
    is Err(_),
  )
  // Real PNG passes
  assert_true(
    @inspect_server.validate_photo_upload(
      "real.png",
      "image/png",
      minimal_png_bytes(),
    )
    is Ok(_),
  )
}

///|
/// Integration test 4: Auth boundary (401), idempotent seed data (3 templates, 5 points w/ 1 overdue, 6 records, 2 tickets), and static .br/.gz serving.
async test "http: auth 401, seed data verification, and precompressed .br/.gz static serving" {
  with_test_server(skip_seed=false, (_app, base_url, _ua, _ga, badges) => {
    // 1. Health endpoint works without auth
    let (h_resp, h_body) = @http.get("\{base_url}/api/health")
    assert_eq(h_resp.code, 200)
    assert_eq(@inspect_server.json_str(parse_obj(h_body.text()), "status", ""), "ok")

    // 2. Internal endpoints reject missing/invalid Bearer with 401
    let (unauth_resp, _) = @http.get("\{base_url}/api/me")
    assert_eq(unauth_resp.code, 401)
    let (bad_resp, _) = @http.get(
      "\{base_url}/api/points",
      headers=bearer_headers("bad-token"),
    )
    assert_eq(bad_resp.code, 401)

    // 3. Seed data verification via authenticated API
    let (me_resp, me_body) = @http.get(
      "\{base_url}/api/me",
      headers=bearer_headers("admin-token"),
    )
    assert_eq(me_resp.code, 200)
    let me_obj = parse_obj(me_body.text())
    guard me_obj.get("summary") is Some(Object(sum)) else {
      abort("missing summary")
    }
    assert_eq(@inspect_server.json_int(sum, "totalPoints", 0), 5)
    assert_eq(@inspect_server.json_int(sum, "overduePoints", 0), 1)
    assert_eq(@inspect_server.json_int(sum, "openTickets", 0), 1)
    assert_eq(@inspect_server.json_int(sum, "closedTickets", 0), 1)
    assert_eq(@inspect_server.json_int(sum, "badgeCount", 0), 2) // 1 open ticket + 1 overdue point
    assert_eq(badges.get(1), Some(2))

    let (tpl_resp, tpl_body) = @http.get(
      "\{base_url}/api/templates",
      headers=bearer_headers("admin-token"),
    )
    assert_eq(tpl_resp.code, 200)
    guard parse_obj(tpl_body.text()).get("items") is Some(Array(tpls)) else {
      abort("missing templates")
    }
    assert_eq(tpls.length(), 3)

    let (rec_resp, rec_body) = @http.get(
      "\{base_url}/api/records",
      headers=bearer_headers("admin-token"),
    )
    assert_eq(rec_resp.code, 200)
    guard parse_obj(rec_body.text()).get("items") is Some(Array(recs)) else {
      abort("missing records")
    }
    assert_eq(recs.length(), 6)

    // 4. Static .br negotiation + Vary: Accept-Encoding + missing asset 404 + SPA fallback
    let br_h : Map[@http.CaseInsensitiveString, String] = Map([])
    br_h[@http.CaseInsensitiveString("Accept-Encoding")] = "gzip, br"
    let (br_resp, br_body) = @http.get(
      "\{base_url}/apps/inspect/assets/main.js",
      headers=br_h,
    )
    assert_eq(br_resp.code, 200)
    assert_eq(br_resp.headers.get("content-encoding"), Some("br"))
    assert_true(
      br_resp.headers
      .get("vary")
      .unwrap_or("")
      .to_lower()
      .contains("accept-encoding"),
    )
    assert_eq(br_body.text(), "BROTLI_INSPECT_PAYLOAD")

    let gz_h : Map[@http.CaseInsensitiveString, String] = Map([])
    gz_h[@http.CaseInsensitiveString("Accept-Encoding")] = "gzip"
    let (gz_resp, _) = @http.get("\{base_url}/assets/main.js", headers=gz_h)
    assert_eq(gz_resp.code, 200)
    assert_eq(gz_resp.headers.get("content-encoding"), Some("gzip"))

    let (miss_resp, _) = @http.get("\{base_url}/assets/not-found.js")
    assert_eq(miss_resp.code, 404)

    let (spa_resp, spa_body) = @http.get("\{base_url}/apps/inspect/scan/abc123")
    assert_eq(spa_resp.code, 200)
    assert_true(spa_body.text().contains("Inspect SPA"))
  })
}

///|
/// Integration test 5: Public QR scan privacy isolation, verify code check, photo upload XSS guard + 60s one-time short link, cooldown blocking, and abnormal ticket -> rectify -> review -> closed lifecycle.
async test "http: public QR scan, privacy isolation, cooldown, photo short link, and full abnormal rectification loop" {
  with_test_server(skip_seed=false, (app, base_url, user_alerts, group_alerts, _badges) => {
    // 1. Create a point with verifyCode and cooldown=10 minutes
    let pt_payload : Map[String, Json] = Map([])
    pt_payload["code"] = Json::string("DC-TEST-09")
    pt_payload["name"] = Json::string("测试配电柜 09")
    pt_payload["area"] = Json::string("C栋机房")
    pt_payload["location"] = Json::string("C栋2F西侧")
    pt_payload["ownerId"] = Json::number(20.0)
    pt_payload["ownerName"] = Json::string("设备维保员")
    pt_payload["templateId"] = Json::string("tpl_dc_daily")
    pt_payload["frequency"] = Json::string("daily")
    pt_payload["publicScanEnabled"] = Json::boolean(true)
    pt_payload["verifyCode"] = Json::string("654321")
    pt_payload["cooldownMinutes"] = Json::number(10.0)

    let (cp_resp, cp_body) = @http.post(
      "\{base_url}/api/points",
      Json::object(pt_payload).stringify(),
      headers=json_headers(token="admin-token"),
    )
    assert_eq(cp_resp.code, 201)
    guard parse_obj(cp_body.text()).get("point") is Some(Object(pt_obj)) else {
      abort("missing point")
    }
    let scan_token = @inspect_server.json_str(pt_obj, "scanToken", "")
    assert_eq(scan_token.length(), 24) // 12 random bytes => 24 hex chars

    // 2. Public GET /api/public/scan/:token -> privacy isolation (NO ownerId, ownerName, verifyCode, alertDialogId)
    let (pub_resp, pub_body) = @http.get(
      "\{base_url}/api/public/scan/\{scan_token}",
    )
    assert_eq(pub_resp.code, 200)
    let pub_text = pub_body.text()
    assert_false(pub_text.contains("654321"))
    assert_false(pub_text.contains("ownerId"))
    assert_false(pub_text.contains("alertDialogId"))
    guard parse_obj(pub_text).get("point") is Some(Object(pub_pt)) else {
      abort("missing public point")
    }
    assert_eq(@inspect_server.json_bool(pub_pt, "requireVerifyCode", false), true)

    // 3. Public photo upload: reject SVG (XSS) with 400; reject wrong verifyCode with 403; accept real PNG
    let boundary = "----InspectBoundary99"
    let svg_body = build_multipart_photo(
      boundary,
      "bad.svg",
      "image/svg+xml",
      @utf8.encode("<svg><script>alert(1)</script></svg>"),
      verify_code="654321",
    )
    let mp_h : Map[@http.CaseInsensitiveString, String] = Map([])
    mp_h[@http.CaseInsensitiveString("Content-Type")] = "multipart/form-data; boundary=\{boundary}"
    let (svg_resp, _) = @http.post(
      "\{base_url}/api/public/scan/\{scan_token}/upload",
      svg_body,
      headers=mp_h,
    )
    assert_eq(svg_resp.code, 400)

    let wrong_vc_body = build_multipart_photo(
      boundary,
      "photo.png",
      "image/png",
      minimal_png_bytes(),
      verify_code="000000",
    )
    let (wvc_resp, _) = @http.post(
      "\{base_url}/api/public/scan/\{scan_token}/upload",
      wrong_vc_body,
      headers=mp_h,
    )
    assert_eq(wvc_resp.code, 403)

    let ok_photo_body = build_multipart_photo(
      boundary,
      "watermarked.png",
      "image/png",
      minimal_png_bytes(),
      verify_code="654321",
    )
    let (up_resp, up_body) = @http.post(
      "\{base_url}/api/public/scan/\{scan_token}/upload",
      ok_photo_body,
      headers=mp_h,
    )
    assert_eq(up_resp.code, 201)
    let up_obj = parse_obj(up_body.text())
    let issue_file_id = @inspect_server.json_str(up_obj, "fileId", "")
    let preview_url = @inspect_server.json_str(up_obj, "previewUrl", "")
    assert_true(issue_file_id.has_prefix("ph_"))
    assert_true(preview_url.has_prefix("/apps/inspect/api/downloads/"))

    // 60s one-time short link: 1st GET returns 200 with nosniff + sandbox CSP; 2nd GET returns 404!
    let (dl1_resp, dl1_body) = @http.get("\{base_url}\{preview_url}")
    assert_eq(dl1_resp.code, 200)
    assert_eq(dl1_resp.headers.get("x-content-type-options"), Some("nosniff"))
    assert_eq(dl1_body.binary(), minimal_png_bytes())
    let (dl2_resp, _) = @http.get("\{base_url}\{preview_url}")
    assert_eq(dl2_resp.code, 404)

    // 4. Submit abnormal QR scan with wrong verifyCode -> 403
    let sub_body = (
      #|{
      #|  "verifyCode": "wrong",
      #|  "inspectorName": "外部维保李师傅",
      #|  "photos": ["
    ) +
      issue_file_id +
      (
        #|"],
        #|  "answers": [
        #|    {"itemId": "dc_temp", "value": "29.5"},
        #|    {"itemId": "dc_humidity", "value": "50"},
        #|    {"itemId": "dc_ups", "value": "normal"},
        #|    {"itemId": "dc_leak", "value": "true"}
        #|  ],
        #|  "remark": "机柜温度过高告警"
        #|}
      )
    let (bad_sub_resp, _) = @http.post(
      "\{base_url}/api/public/scan/\{scan_token}/submit",
      sub_body,
      headers=json_headers(),
    )
    assert_eq(bad_sub_resp.code, 403)

    // 5. Submit abnormal QR scan with valid verifyCode -> 201 + auto-creates abnormal ticket + alerts owner & group
    let good_sub_body = sub_body.replace(old="\"wrong\"", new="\"654321\"")
    let (sub_resp, sub_res_body) = @http.post(
      "\{base_url}/api/public/scan/\{scan_token}/submit",
      good_sub_body,
      headers=json_headers(),
    )
    assert_eq(sub_resp.code, 201)
    let sub_obj = parse_obj(sub_res_body.text())
    assert_eq(@inspect_server.json_str(sub_obj, "result", ""), "abnormal")
    assert_eq(@inspect_server.json_bool(sub_obj, "ticketCreated", false), true)
    assert_true(user_alerts.length() >= 1)
    assert_true(group_alerts.length() >= 1)

    // 6. Immediate duplicate submission within 10-min cooldown -> 409 COOLDOWN_ACTIVE
    let (dup_resp, dup_body) = @http.post(
      "\{base_url}/api/public/scan/\{scan_token}/submit",
      good_sub_body,
      headers=json_headers(),
    )
    assert_eq(dup_resp.code, 409)
    assert_eq(
      @inspect_server.json_str(parse_obj(dup_body.text()), "code", ""),
      "COOLDOWN_ACTIVE",
    )

    // 7. Full abnormal ticket workflow: pending -> in_progress -> pending_review (with rectify photo) -> closed
    let (tk_list_resp, tk_list_body) = @http.get(
      "\{base_url}/api/tickets?status=pending",
      headers=bearer_headers("member-token"),
    )
    assert_eq(tk_list_resp.code, 200)
    guard parse_obj(tk_list_body.text()).get("items") is Some(Array(tks)) else {
      abort("missing tickets")
    }
    let mut target_ticket_id = ""
    for item in tks {
      if item is Object(tm) &&
        @inspect_server.json_str(tm, "pointCode", "") == "DC-TEST-09" {
        target_ticket_id = @inspect_server.json_str(tm, "id", "")
      }
    }
    assert_true(target_ticket_id != "")

    // Upload rectify photo via authenticated /api/uploads
    let auth_mp_h : Map[@http.CaseInsensitiveString, String] = Map([])
    auth_mp_h[@http.CaseInsensitiveString("Content-Type")] = "multipart/form-data; boundary=\{boundary}"
    auth_mp_h[@http.CaseInsensitiveString("Authorization")] = "Bearer member-token"
    let (rup_resp, rup_body) = @http.post(
      "\{base_url}/api/uploads?purpose=rectify",
      build_multipart_photo(
        boundary,
        "after-fix.png",
        "image/png",
        minimal_png_bytes(),
      ),
      headers=auth_mp_h,
    )
    assert_eq(rup_resp.code, 201)
    let rectify_file_id = @inspect_server.json_str(
      parse_obj(rup_body.text()),
      "fileId",
      "",
    )

    // Start rectification: pending -> in_progress
    let (s1_resp, _) = @http.request(
      "\{base_url}/api/tickets/\{target_ticket_id}",
      @http.Patch,
      json_headers(token="member-token"),
      "{\"status\":\"in_progress\"}",
    )
    assert_eq(s1_resp.code, 200)

    // Submit rectification without note -> 400
    let (s2_bad, _) = @http.request(
      "\{base_url}/api/tickets/\{target_ticket_id}",
      @http.Patch,
      json_headers(token="member-token"),
      "{\"status\":\"pending_review\",\"rectifyNote\":\"\"}",
    )
    assert_eq(s2_bad.code, 400)

    // Submit rectification with note + rectify photo -> pending_review
    let (s2_resp, _) = @http.request(
      "\{base_url}/api/tickets/\{target_ticket_id}",
      @http.Patch,
      json_headers(token="member-token"),
      "{\"status\":\"pending_review\",\"rectifyNote\":\"已清洗精密空调滤网并调低设定温度至22℃\",\"rectifyPhotos\":[\"\{rectify_file_id}\"]}",
    )
    assert_eq(s2_resp.code, 200)

    // Review approve -> closed
    let (s3_resp, s3_body) = @http.request(
      "\{base_url}/api/tickets/\{target_ticket_id}",
      @http.Patch,
      json_headers(token="admin-token"),
      "{\"status\":\"closed\",\"reviewNote\":\"复测温度22.1℃，恢复正常予以销项\"}",
    )
    assert_eq(s3_resp.code, 200)
    guard parse_obj(s3_body.text()).get("ticket") is Some(Object(closed_tk)) else {
      abort("missing closed ticket")
    }
    assert_eq(@inspect_server.json_str(closed_tk, "status", ""), "closed")

    // Sign batch 60s short links for issue + rectify photos
    let (sign_resp, sign_body) = @http.post(
      "\{base_url}/api/files/sign",
      "{\"fileIds\":[\"\{issue_file_id}\",\"\{rectify_file_id}\"],\"inline\":true}",
      headers=json_headers(token="admin-token"),
    )
    assert_eq(sign_resp.code, 200)
    guard parse_obj(sign_body.text()).get("links") is Some(Object(links)) else {
      abort("missing links")
    }
    assert_true(links.contains(issue_file_id))
    assert_true(links.contains(rectify_file_id))

    // Disable public scan -> unauthenticated GET returns 403, authenticated GET returns 200
    let pt_id = @inspect_server.json_str(pt_obj, "id", "")
    let (dis_resp, _) = @http.request(
      "\{base_url}/api/points/\{pt_id}",
      @http.Patch,
      json_headers(token="admin-token"),
      "{\"publicScanEnabled\":false}",
    )
    assert_eq(dis_resp.code, 200)
    let (pub_403, _) = @http.get("\{base_url}/api/public/scan/\{scan_token}")
    assert_eq(pub_403.code, 403)
    let (auth_200, _) = @http.get(
      "\{base_url}/api/public/scan/\{scan_token}",
      headers=bearer_headers("member-token"),
    )
    assert_eq(auth_200.code, 200)

    // Export one-time short link: 1st GET -> 200, 2nd GET -> 404
    let (exp_resp, exp_body) = @http.post(
      "\{base_url}/api/exports",
      "{\"filename\":\"inspect.xlsx\",\"contentBase64\":\"UEsDBAoAAAAA\"}",
      headers=json_headers(token="admin-token"),
    )
    assert_eq(exp_resp.code, 200)
    let exp_url = @inspect_server.json_str(parse_obj(exp_body.text()), "url", "")
    let (exp_dl1, _) = @http.get("\{base_url}\{exp_url}")
    assert_eq(exp_dl1.code, 200)
    let (exp_dl2, _) = @http.get("\{base_url}\{exp_url}")
    assert_eq(exp_dl2.code, 404)

    // 8. Overdue periodic scanner dedup test
    let scan1 = app.run_overdue_scan()
    assert_eq(scan1.overdue_points, 1)
    assert_eq(scan1.alerts_sent, 1)
    let scan2 = app.run_overdue_scan()
    assert_eq(scan2.overdue_points, 1)
    assert_eq(scan2.alerts_sent, 0) // deduplicated on same UTC day
  })
}

///|
fn assert_valid_search_entry(entry : Map[String, Json]) -> Unit raise {
  let id = @inspect_server.json_str(entry, "id", "")
  let title = @inspect_server.json_str(entry, "title", "")
  assert_true(id != "")
  assert_true(title != "")
  assert_true(entry.contains("desc"))
  assert_true(entry.contains("activity"))
  assert_true(entry.contains("icon"))
  // Verify tags <= 3 and tone strictly within allowed enum
  guard entry.get("tags") is Some(Array(tags)) else { abort("missing tags") }
  assert_true(tags.length() <= 3)
  for tag in tags {
    guard tag is Object(tm) else { abort("tag must be object") }
    let tname = @inspect_server.json_str(tm, "name", "")
    let tone = @inspect_server.json_str(tm, "tone", "")
    assert_true(tname != "")
    assert_true(
      tone == "success" ||
      tone == "danger" ||
      tone == "warning" ||
      tone == "info" ||
      tone == "muted",
    )
    assert_false(tname.to_lower().contains("dootask"))
  }
  // Verify open.key == "home" and flat primitive open.query
  guard entry.get("open") is Some(Object(open_obj)) else {
    abort("missing open")
  }
  assert_eq(@inspect_server.json_str(open_obj, "key", ""), "home")
  guard open_obj.get("query") is Some(Object(q)) else {
    abort("missing open.query")
  }
  for _, v in q {
    match v {
      String(_) | Number(_, ..) | True | False => ()
      _ => abort("open.query values must be flat primitives")
    }
  }
}

///|
/// Integration test 6: Federated unified search (Contract §1.5)
/// Covers auth 401, empty term, q fallback, core entities (tickets/points/templates/records),
/// sensitive field isolation (verifyCode/scanToken), cursor pagination, tags/open.query validation,
/// and Accept-Language zh/en localization.
async test "http: unified-search contract, entities, privacy, pagination, and i18n tags" {
  with_test_server(skip_seed=false, (_app, base_url, _ua, _ga, _badges) => {
    // 1. Unauthenticated / invalid token -> 401
    let (r401, _) = @http.get("\{base_url}/api/unified-search?term=2026")
    assert_eq(r401.code, 401)
    let (r401_bad, _) = @http.get(
      "\{base_url}/api/unified-search?term=2026",
      headers=bearer_headers("invalid-token"),
    )
    assert_eq(r401_bad.code, 401)

    // 2. Empty / whitespace term -> empty entries, isPaginated=false, cursor=null
    let (r_empty, b_empty) = @http.get(
      "\{base_url}/api/unified-search?term=%20%20",
      headers=bearer_headers("member-token"),
    )
    assert_eq(r_empty.code, 200)
    let empty_obj = parse_obj(b_empty.text())
    guard empty_obj.get("entries") is Some(Array(empty_arr)) else {
      abort("missing entries")
    }
    assert_eq(empty_arr.length(), 0)
    assert_eq(empty_obj.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(empty_obj.get("cursor"), Some(Json::null()))

    // 3. `q` fallback & ticket entity hit (INS-2026-0001) + zh tags
    let zh_h = bearer_headers("member-token")
    zh_h[@http.CaseInsensitiveString("Accept-Language")] = "zh-CN,zh;q=0.9"
    let (r_tk, b_tk) = @http.get(
      "\{base_url}/api/unified-search?q=INS-2026-0001",
      headers=zh_h,
    )
    assert_eq(r_tk.code, 200)
    guard parse_obj(b_tk.text()).get("entries") is Some(Array(tk_arr)) else {
      abort("missing ticket entries")
    }
    assert_eq(tk_arr.length(), 1)
    guard tk_arr[0] is Object(tk0) else { abort("entry not object") }
    assert_valid_search_entry(tk0)
    assert_eq(@inspect_server.json_str(tk0, "id", ""), "ticket:tkt_seed_01")
    guard tk0.get("open") is Some(Object(tk_open)) else { abort("missing open") }
    guard tk_open.get("query") is Some(Object(tk_q)) else {
      abort("missing query")
    }
    assert_eq(@inspect_server.json_str(tk_q, "tab", ""), "tickets")
    assert_eq(@inspect_server.json_str(tk_q, "ticketId", ""), "tkt_seed_01")
    guard tk0.get("tags") is Some(Array(zh_tags)) else { abort("missing tags") }
    guard zh_tags[0] is Object(zh_t0) else { abort("missing tag 0") }
    assert_eq(@inspect_server.json_str(zh_t0, "name", ""), "异常工单")

    // 4. English Accept-Language localization on ticket + point hits
    let en_h = bearer_headers("admin-token")
    en_h[@http.CaseInsensitiveString("Accept-Language")] = "en-US,en;q=0.9"
    let (r_tk_en, b_tk_en) = @http.get(
      "\{base_url}/api/unified-search?term=INS-2026-0001",
      headers=en_h,
    )
    assert_eq(r_tk_en.code, 200)
    guard parse_obj(b_tk_en.text()).get("entries") is Some(Array(en_arr)) else {
      abort("missing en entries")
    }
    guard en_arr[0] is Object(en0) else { abort("entry not object") }
    assert_valid_search_entry(en0)
    guard en0.get("tags") is Some(Array(en_tags)) else { abort("missing tags") }
    guard en_tags[0] is Object(en_t0) else { abort("missing tag 0") }
    assert_eq(@inspect_server.json_str(en_t0, "name", ""), "Ticket")
    guard en_tags[1] is Object(en_t1) else { abort("missing tag 1") }
    assert_eq(@inspect_server.json_str(en_t1, "name", ""), "Pending")

    // 5. Point hit (DC-A01)
    let (r_pt, b_pt) = @http.get(
      "\{base_url}/api/unified-search?term=DC-A01",
      headers=en_h,
    )
    assert_eq(r_pt.code, 200)
    guard parse_obj(b_pt.text()).get("entries") is Some(Array(pt_arr)) else {
      abort("missing point entries")
    }
    assert_true(pt_arr.length() >= 1)
    guard pt_arr[0] is Object(pt0) else { abort("entry not object") }
    assert_valid_search_entry(pt0)
    assert_eq(@inspect_server.json_str(pt0, "id", ""), "point:pt_dc_01")
    guard pt0.get("open") is Some(Object(pt_open)) else { abort("missing open") }
    guard pt_open.get("query") is Some(Object(pt_q)) else {
      abort("missing query")
    }
    assert_eq(@inspect_server.json_str(pt_q, "tab", ""), "points")
    assert_eq(@inspect_server.json_str(pt_q, "pointId", ""), "pt_dc_01")

    // 6. Template hit (tpl_fire_monthly) and Record hit (rec_seed_02)
    let (r_tpl, b_tpl) = @http.get(
      "\{base_url}/api/unified-search?term=%E6%B6%88%E9%98%B2%E5%99%A8%E6%9D%90%E6%9C%88%E6%A3%80",
      headers=zh_h,
    )
    assert_eq(r_tpl.code, 200)
    guard parse_obj(b_tpl.text()).get("entries") is Some(Array(tpl_arr)) else {
      abort("missing tpl entries")
    }
    let mut found_tpl = false
    for item in tpl_arr {
      if item is Object(m) {
        assert_valid_search_entry(m)
        if @inspect_server.json_str(m, "id", "") == "template:tpl_fire_monthly" {
          found_tpl = true
        }
      }
    }
    assert_true(found_tpl)

    let (r_rec, b_rec) = @http.get(
      "\{base_url}/api/unified-search?term=0.8",
      headers=zh_h,
    )
    assert_eq(r_rec.code, 200)
    guard parse_obj(b_rec.text()).get("entries") is Some(Array(rec_arr)) else {
      abort("missing rec entries")
    }
    assert_eq(rec_arr.length(), 1)
    guard rec_arr[0] is Object(rec0) else { abort("rec not object") }
    assert_valid_search_entry(rec0)
    assert_eq(@inspect_server.json_str(rec0, "id", ""), "record:rec_seed_02")
    guard rec0.get("open") is Some(Object(rec_open)) else {
      abort("missing open")
    }
    guard rec_open.get("query") is Some(Object(rec_q)) else {
      abort("missing query")
    }
    assert_eq(@inspect_server.json_str(rec_q, "tab", ""), "records")
    assert_eq(@inspect_server.json_str(rec_q, "recordId", ""), "rec_seed_02")

    // 7. Sensitive fields (verifyCode & scanToken) MUST NOT be searchable or leaked
    let secret_pt : Map[String, Json] = Map([])
    secret_pt["code"] = Json::string("SEC-PT-01")
    secret_pt["name"] = Json::string("保密配电箱")
    secret_pt["area"] = Json::string("地下室")
    secret_pt["templateId"] = Json::string("tpl_dc_daily")
    secret_pt["verifyCode"] = Json::string("998877")
    let (sp_resp, sp_body) = @http.post(
      "\{base_url}/api/points",
      Json::object(secret_pt).stringify(),
      headers=json_headers(token="admin-token"),
    )
    assert_eq(sp_resp.code, 201)
    guard parse_obj(sp_body.text()).get("point") is Some(Object(sp_obj)) else {
      abort("missing created point")
    }
    let sp_token = @inspect_server.json_str(sp_obj, "scanToken", "")
    assert_true(sp_token.length() == 24)

    let (r_vc, b_vc) = @http.get(
      "\{base_url}/api/unified-search?term=998877",
      headers=bearer_headers("member-token"),
    )
    assert_eq(r_vc.code, 200)
    guard parse_obj(b_vc.text()).get("entries") is Some(Array(vc_arr)) else {
      abort("missing vc entries")
    }
    assert_eq(vc_arr.length(), 0)

    let (r_st, b_st) = @http.get(
      "\{base_url}/api/unified-search?term=\{sp_token}",
      headers=bearer_headers("member-token"),
    )
    assert_eq(r_st.code, 200)
    guard parse_obj(b_st.text()).get("entries") is Some(Array(st_arr)) else {
      abort("missing st entries")
    }
    assert_eq(st_arr.length(), 0)

    // 8. Cursor pagination (limit=2) with no duplicates and clean terminal page
    let seen_ids : Array[String] = []
    let mut cursor = "0"
    let mut pages = 0
    while true {
      let (rp, bp) = @http.get(
        "\{base_url}/api/unified-search?term=DC&limit=2&cursor=\{cursor}",
        headers=zh_h,
      )
      assert_eq(rp.code, 200)
      let pobj = parse_obj(bp.text())
      guard pobj.get("entries") is Some(Array(earr)) else {
        abort("missing page entries")
      }
      assert_true(earr.length() <= 2)
      for e in earr {
        guard e is Object(em) else { abort("entry not obj") }
        assert_valid_search_entry(em)
        let eid = @inspect_server.json_str(em, "id", "")
        assert_false(seen_ids.contains(eid))
        seen_ids.push(eid)
      }
      pages += 1
      let has_more = @inspect_server.json_bool(pobj, "isPaginated", false)
      if !has_more {
        assert_eq(pobj.get("cursor"), Some(Json::null()))
        break
      }
      cursor = @inspect_server.json_str(pobj, "cursor", "")
      assert_true(cursor != "")
      assert_true(pages < 20)
    }
    assert_true(pages >= 2)
    assert_true(seen_ids.length() >= 3)

    // 9. Out-of-bounds cursor returns empty + non-paginated
    let (r_oob, b_oob) = @http.get(
      "\{base_url}/api/unified-search?term=DC&limit=5&cursor=999",
      headers=zh_h,
    )
    assert_eq(r_oob.code, 200)
    let oob_obj = parse_obj(b_oob.text())
    guard oob_obj.get("entries") is Some(Array(oob_arr)) else {
      abort("missing oob entries")
    }
    assert_eq(oob_arr.length(), 0)
    assert_eq(oob_obj.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(oob_obj.get("cursor"), Some(Json::null()))
  })
}
