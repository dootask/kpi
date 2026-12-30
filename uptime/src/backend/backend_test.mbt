///|
fn bearer_headers(
  token : String,
) -> Map[@http.CaseInsensitiveString, String] {
  let h : Map[@http.CaseInsensitiveString, String] = Map([])
  h[@http.CaseInsensitiveString("Authorization")] = "Bearer \{token}"
  h
}

///|
fn json_headers(
  token? : String,
) -> Map[@http.CaseInsensitiveString, String] {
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
fn test_admin() -> @uptime_server.AuthUser {
  {
    userid: 1001,
    nickname: "运维管理员",
    email: "admin@corp.test",
    avatar: "",
    is_admin: true,
    token: "dta_admin",
  }
}

///|
fn test_member() -> @uptime_server.AuthUser {
  {
    userid: 2002,
    nickname: "普通成员",
    email: "member@corp.test",
    avatar: "",
    is_admin: false,
    token: "dta_member",
  }
}

///|
fn valid_png_bytes() -> Bytes {
  // Minimal valid 1x1 PNG
  let hex = "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082"
  match @plugin_kit.hex_to_bytes(hex) {
    Some(b) => b
    None => abort("invalid hex")
  }
}

///|
fn build_multipart_file(
  boundary : String,
  field_name : String,
  filename : String,
  content_type : String,
  data : Bytes,
) -> Bytes {
  let head = "--\{boundary}\r\nContent-Disposition: form-data; name=\"\{field_name}\"; filename=\"\{filename}\"\r\nContent-Type: \{content_type}\r\n\r\n"
  let tail = "\r\n--\{boundary}--\r\n"
  let hb = @utf8.encode(head)
  let tb = @utf8.encode(tail)
  let out : Array[Byte] = []
  for b in hb {
    out.push(b)
  }
  for b in data {
    out.push(b)
  }
  for b in tb {
    out.push(b)
  }
  Bytes::from_array(out)
}

///|
async fn with_test_server(
  skip_seed~ : Bool = false,
  allow_private_net~ : Bool = true,
  run : async (@uptime_server.AppState, String) -> Unit,
) -> Unit {
  let tmp = @fs.tmpdir(prefix="uptime_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })

  let sdir = "\{tmp}/public"
  let ldir = "\{tmp}/logos"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir("\{sdir}/assets", permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(ldir, permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file(
    "\{sdir}/index.html",
    "<!doctype html><html><body>Uptime SPA</body></html>",
  )
  @fs.write_file("\{sdir}/assets/app.js", "console.log('uptime');")
  @fs.write_file("\{sdir}/assets/app.js.br", "FAKE_BROTLI_BYTES")
  let sample_gz = Bytes::from_array([
    b'\x1f', b'\x8b', b'\x08', b'\x00', b'\x00', b'\x00', b'\x00', b'\x00',
    b'\x00', b'\x03', b'\x4b', b'\xce', b'\xcf', b'\x2b', b'\xce', b'\xcf',
    b'\x49', b'\xd5', b'\xcb', b'\xc9', b'\x4f', b'\xd7', b'\x50', b'\x2f',
    b'\x2d', b'\x28', b'\xc9', b'\xcc', b'\x4d', b'\x55', b'\xd7', b'\xb4',
    b'\x06', b'\x00', b'\x4f', b'\x3e', b'\x2d', b'\x06', b'\x16', b'\x00',
    b'\x00', b'\x00',
  ])
  @fs.write_file("\{sdir}/assets/app.js.gz", sample_gz)

  let config : @uptime_server.AppConfig = {
    db_path: "\{tmp}/uptime.db",
    logos_dir: ldir,
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "uptime",
    app_secret: "",
    admin_user_ids: [1001],
    allow_private_net,
    skip_seed,
    dev_bypass_auth: false,
    version: @uptime_server.APP_VERSION,
  }
  let app = @uptime_server.AppState::init(config)
  defer app.close()
  app.set_auth_hook(
    Some(tok => {
      if tok == "dta_admin" {
        Some(test_admin())
      } else if tok == "dta_member" {
        Some(test_member())
      } else {
        None
      }
    }),
  )
  app.set_notify_hook(Some((_, _) => true))
  app.set_group_notify_hook(Some((_, _) => true))
  app.set_badge_hook(Some((_, _) => ()))
  app.set_oncall_hook(Some((_, _) => []))

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  defer srv.close()
  let base_url = "http://127.0.0.1:\{srv.addr.port()}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))
    run(app, base_url)
  })
}

///|
test "OpenSSL X.509 certificate parsing computes exact remaining days, issuer, and subject" {
  let now_sec = @plugin_kit.now_sec()

  // 1. Valid cert expiring in 45 days
  let pem_45 = @uptime_server.generate_test_x509_pem(
    "status.corp.example",
    "Let's Encrypt Test",
    45,
  )
  assert_true(pem_45.contains("BEGIN CERTIFICATE"))
  let info_45 = @uptime_server.parse_x509_pem_cert(pem_45, now_epoch_sec=now_sec)
  assert_true(info_45.ok)
  let d45 = info_45.ssl_days_remaining.unwrap_or(-999)
  assert_true(d45 >= 44 && d45 <= 45)
  assert_eq(info_45.ssl_issuer, Some("Let's Encrypt Test"))
  assert_eq(info_45.ssl_subject, Some("status.corp.example"))
  assert_true(info_45.ssl_expires_at is Some(_))

  // 2. Expiring soon cert (10 days -> matches d14 tier)
  let pem_10 = @uptime_server.generate_test_x509_pem(
    "api.corp.example",
    "DigiCert Test",
    10,
  )
  let info_10 = @uptime_server.parse_x509_pem_cert(pem_10, now_epoch_sec=now_sec)
  assert_true(info_10.ok)
  let d10 = info_10.ssl_days_remaining.unwrap_or(-999)
  assert_true(d10 >= 9 && d10 <= 10)
  assert_eq(
    @uptime_server.match_ssl_alert_tier(info_10.ssl_days_remaining),
    Some("d14"),
  )

  // 3. Expired cert (-5 days -> matches expired tier)
  let pem_exp = @uptime_server.generate_test_x509_pem(
    "old.corp.example",
    "Expired CA",
    -5,
  )
  let info_exp = @uptime_server.parse_x509_pem_cert(
    pem_exp,
    now_epoch_sec=now_sec,
  )
  assert_true(info_exp.ok)
  assert_true(info_exp.ssl_days_remaining.unwrap_or(1) <= -5)
  assert_eq(
    @uptime_server.match_ssl_alert_tier(info_exp.ssl_days_remaining),
    Some("expired"),
  )

  // 4. Invalid PEM returns ok=false cleanly
  let bad = @uptime_server.parse_x509_pem_cert("not a cert")
  assert_false(bad.ok)
}

///|
test "SSRF target validation always blocks cloud metadata and toggles private net" {
  // Always blocked even with allow_private=true
  assert_true(
    @uptime_server.validate_probe_target_input(
      "http",
      "http://169.254.169.254/latest/meta-data/",
      allow_private=true,
    )
    is Err(_),
  )
  assert_true(
    @uptime_server.validate_probe_target_input(
      "http",
      "http://100.100.100.200/latest/meta-data/",
      allow_private=true,
    )
    is Err(_),
  )
  assert_true(
    @uptime_server.validate_probe_target_input(
      "http",
      "http://metadata.google.internal/computeMetadata/v1/",
      allow_private=true,
    )
    is Err(_),
  )
  assert_true(
    @uptime_server.validate_probe_target_input(
      "http",
      "http://[::ffff:169.254.169.254]/",
      allow_private=true,
    )
    is Err(_),
  )
  assert_true(
    @uptime_server.validate_probe_target_input(
      "tcp",
      "169.254.170.2:80",
      allow_private=true,
    )
    is Err(_),
  )
  assert_true(
    @uptime_server.validate_hostname_ssrf("fe80::1", allow_private=true)
    is Err(_),
  )

  // Private intranet allowed when allow_private=true
  assert_true(
    @uptime_server.validate_probe_target_input(
      "http",
      "http://10.0.1.25:8080/health",
      allow_private=true,
    )
    is Ok(_),
  )
  assert_true(
    @uptime_server.validate_probe_target_input(
      "tcp",
      "192.168.10.8:3306",
      allow_private=true,
    )
    is Ok(_),
  )

  // Private intranet blocked when allow_private=false
  assert_true(
    @uptime_server.validate_probe_target_input(
      "http",
      "http://10.0.0.5:8080/health",
      allow_private=false,
    )
    is Err(_),
  )
  assert_true(
    @uptime_server.validate_probe_target_input(
      "tcp",
      "192.168.1.10:3306",
      allow_private=false,
    )
    is Err(_),
  )
  assert_true(
    @uptime_server.validate_probe_target_input(
      "http",
      "http://127.0.0.1:3000",
      allow_private=false,
    )
    is Err(_),
  )
  assert_true(
    @uptime_server.validate_probe_target_input(
      "http",
      "https://www.dootask.com",
      allow_private=false,
    )
    is Ok(_),
  )
}

///|
async test "seed idempotency, WAL mode, skip_seed, and auth/RBAC boundaries" {
  // 1. skip_seed=true starts empty
  with_test_server(skip_seed=true, (app, _base_url) => {
    assert_eq(app.store.journal_mode().to_lower(), "wal")
    assert_eq(app.store.count_monitors(), 0)
    assert_eq(app.store.count_incidents(), 0)
    assert_eq(app.store.count_status_pages(), 0)
  })

  // 2. Default seed creates 4 monitors, 2 notices, 1 status page idempotently + auth checks
  with_test_server(skip_seed=false, (app, base_url) => {
    assert_eq(app.store.count_monitors(), 4)
    assert_eq(app.store.count_incidents(), 2)
    assert_eq(app.store.count_status_pages(), 1)
    // Calling seed_if_empty again must remain idempotent
    app.store.seed_if_empty()
    assert_eq(app.store.count_monitors(), 4)
    assert_eq(app.store.count_incidents(), 2)
    assert_eq(app.store.count_status_pages(), 1)

    // Health endpoints work without auth
    let (h1, hb1) = @http.get("\{base_url}/api/health")
    assert_eq(h1.code, 200)
    assert_true(hb1.text().contains("moonbit-native"))
    let (h2, _) = @http.get("\{base_url}/apps/uptime/api/public/health")
    assert_eq(h2.code, 200)

    // Internal endpoints without token -> 401
    let (u1, _) = @http.get("\{base_url}/api/me")
    assert_eq(u1.code, 401)
    let (u2, _) = @http.get(
      "\{base_url}/api/monitors",
      headers=bearer_headers("dta_invalid"),
    )
    assert_eq(u2.code, 401)
    let (u3, _) = @http.post(
      "\{base_url}/api/exports",
      "{}",
      headers=json_headers(),
    )
    assert_eq(u3.code, 401)

    // Member can read monitors (200), cannot create (403)
    let (m_read, _) = @http.get(
      "\{base_url}/api/monitors",
      headers=bearer_headers("dta_member"),
    )
    assert_eq(m_read.code, 200)
    let (m_write, _) = @http.post(
      "\{base_url}/api/monitors",
      "{\"name\":\"Test\",\"type\":\"http\",\"target\":\"https://example.com\"}",
      headers=json_headers(token="dta_member"),
    )
    assert_eq(m_write.code, 403)

    // Admin SSRF cloud metadata blocked with 400
    let (ssrf1, _) = @http.post(
      "\{base_url}/api/monitors",
      "{\"name\":\"IMDS\",\"type\":\"http\",\"target\":\"http://169.254.169.254/latest/meta-data/\"}",
      headers=json_headers(token="dta_admin"),
    )
    assert_eq(ssrf1.code, 400)
    let (ssrf2, _) = @http.post(
      "\{base_url}/api/monitors",
      "{\"name\":\"AliIMDS\",\"type\":\"http\",\"target\":\"http://100.100.100.200/latest/\"}",
      headers=json_headers(token="dta_admin"),
    )
    assert_eq(ssrf2.code, 400)
    let (ssrf3, _) = @http.post(
      "\{base_url}/api/monitors",
      "{\"name\":\"GCPIMDS\",\"type\":\"http\",\"target\":\"http://metadata.google.internal/computeMetadata/v1/\"}",
      headers=json_headers(token="dta_admin"),
    )
    assert_eq(ssrf3.code, 400)
  })
}

///|
async test "probing debounce, auto incident + MTTR, bot alerts (users/groups/oncall), SSL dedup, and real HTTP/TCP probes" {
  with_test_server(skip_seed=false, (app, base_url) => {
    let sent_users : Array[(Int32, String)] = []
    let sent_groups : Array[(Int32, String)] = []
    let badge_updates : Array[(Int32, Int32)] = []

    app.set_notify_hook(
      Some((uid, text) => {
        sent_users.push((uid, text))
        true
      }),
    )
    app.set_group_notify_hook(
      Some((gid, text) => {
        sent_groups.push((gid, text))
        true
      }),
    )
    app.set_badge_hook(
      Some((uid, cnt) => badge_updates.push((uid, cnt))),
    )
    app.set_oncall_hook(
      Some((_, _) => [
        { userid: 3003, nickname: "值班工程师", email: "", avatar: "" },
      ]),
    )

    // Configure alert policy with user + group + oncall
    let cfg_body =
      #|{"enabled":true,"sslAlertEnabled":true,"recipientUsers":[{"userid":1001,"nickname":"运维管理员"}],"recipientGroups":[{"dialogId":888,"name":"SRE 告警群"}],"oncallEnabled":true,"oncallScheduleSlug":"sre-core"}
    let (cfg_res, _) = @http.request(
      "\{base_url}/api/settings",
      @http.Patch,
      json_headers(token="dta_admin"),
      cfg_body,
    )
    assert_eq(cfg_res.code, 200)

    // Create monitor with retryThreshold=2
    let create_body =
      #|{"name":"支付核心接口","groupName":"核心业务","type":"http","target":"https://pay.corp.example/health","intervalSec":60,"timeoutMs":3000,"retryThreshold":2}
    let (cr_res, cr_data) = @http.post(
      "\{base_url}/api/monitors",
      create_body,
      headers=json_headers(token="dta_admin"),
    )
    assert_eq(cr_res.code, 201)
    let cr_obj = parse_obj(cr_data.text())
    let mon_id = match cr_obj.get("monitor") {
      Some(Object(mm)) => @uptime_server.json_str(mm, "id", "")
      _ => abort("missing monitor")
    }
    assert_true(mon_id != "")

    // 1st failure -> degraded (debounced)
    app.set_probe_hook(
      Some(_ => {
        status: "down",
        latency_ms: 3001,
        status_code: None,
        message: "HTTP timeout",
        ssl_days_remaining: None,
        ssl_expires_at: None,
        ssl_issuer: None,
      }),
    )
    let (p1_res, p1_data) = @http.post(
      "\{base_url}/api/monitors/\{mon_id}/probe",
      "",
      headers=json_headers(token="dta_admin"),
    )
    assert_eq(p1_res.code, 200)
    let p1 = parse_obj(p1_data.text())
    assert_eq(@uptime_server.json_bool(p1, "flippedToDown", true), false)
    assert_eq(sent_users.length(), 0)

    // 2nd consecutive failure -> flips to down, opens auto incident, alerts 1001 + 3003 + group 888
    let (p2_res, p2_data) = @http.post(
      "\{base_url}/api/monitors/\{mon_id}/probe",
      "",
      headers=json_headers(token="dta_admin"),
    )
    assert_eq(p2_res.code, 200)
    let p2 = parse_obj(p2_data.text())
    assert_eq(@uptime_server.json_bool(p2, "flippedToDown", false), true)
    assert_true(
      sent_users.iter().any(p => p.0 == 1001 && p.1.contains("服务宕机告警")),
    )
    assert_true(
      sent_users.iter().any(p => p.0 == 3003 && p.1.contains("open-micro-app")),
    )
    assert_true(
      sent_groups.iter().any(p => p.0 == 888 && p.1.contains("支付核心接口")),
    )
    assert_true(badge_updates.iter().any(b => b.0 == 1001 && b.1 == 1))

    // 3rd probe succeeds with SSL expiring in 12d -> auto-resolves incident + recovery alert + SSL alert
    let ssl_exp = @plugin_kit.format_iso_ms(
      @plugin_kit.now_ms() + 12L * 86_400_000L,
    )
    app.set_probe_hook(
      Some(_ => {
        status: "up",
        latency_ms: 42,
        status_code: Some(200),
        message: "HTTP 200 OK",
        ssl_days_remaining: Some(12),
        ssl_expires_at: Some(ssl_exp),
        ssl_issuer: Some("Let's Encrypt"),
      }),
    )
    let (p3_res, p3_data) = @http.post(
      "\{base_url}/api/monitors/\{mon_id}/probe",
      "",
      headers=json_headers(token="dta_admin"),
    )
    assert_eq(p3_res.code, 200)
    let p3 = parse_obj(p3_data.text())
    assert_eq(@uptime_server.json_bool(p3, "flippedToUp", false), true)
    assert_true(sent_users.iter().any(p => p.1.contains("服务已恢复")))
    assert_true(sent_users.iter().any(p => p.1.contains("SSL 证书即将到期")))
    assert_eq(app.store.count_unresolved_incidents(), 0)

    // 4th probe with same 12d SSL should NOT duplicate SSL alert
    let prev_user_alerts = sent_users.length()
    let (p4_res, _) = @http.post(
      "\{base_url}/api/monitors/\{mon_id}/probe",
      "",
      headers=json_headers(token="dta_admin"),
    )
    assert_eq(p4_res.code, 200)
    assert_eq(sent_users.length(), prev_user_alerts)

    // Real native HTTP & TCP probe against the running test server itself!
    app.set_probe_hook(None)
    let http_ok = @uptime_server.probe_http_native(
      "\{base_url}/api/health",
      expected_status=200,
      keyword="moonbit-native",
      timeout_ms=3000,
      allow_private=true,
    )
    assert_eq(http_ok.status, "up")
    assert_eq(http_ok.status_code, Some(200))

    let http_bad_kw = @uptime_server.probe_http_native(
      "\{base_url}/api/health",
      expected_status=200,
      keyword="nonexistent_marker_xyz",
      timeout_ms=3000,
      allow_private=true,
    )
    assert_eq(http_bad_kw.status, "down")

    let port_str = base_url.split(":").collect().last().unwrap_or("3000")
    let tcp_ok = @uptime_server.probe_tcp_native(
      "127.0.0.1:\{port_str}",
      timeout_ms=3000,
      allow_private=true,
    )
    assert_eq(tcp_ok.status, "up")
  })
}

///|
async test "heartbeat push (/api/public/heartbeat/:token & /push/:token) and timeout auto-recovery" {
  with_test_server(skip_seed=false, (app, base_url) => {
    let create_body =
      #|{"name":"财务对账脚本","groupName":"定时脚本","type":"heartbeat","target":"cron-finance-reconcile","intervalSec":60,"retryThreshold":1}
    let (cr_res, cr_data) = @http.post(
      "\{base_url}/api/monitors",
      create_body,
      headers=json_headers(token="dta_admin"),
    )
    assert_eq(cr_res.code, 201)
    let cr_obj = parse_obj(cr_data.text())
    let (mon_id, hb_token) = match cr_obj.get("monitor") {
      Some(Object(mm)) =>
        (
          @uptime_server.json_str(mm, "id", ""),
          @uptime_server.json_str(mm, "heartbeatToken", ""),
        )
      _ => abort("missing monitor")
    }
    assert_true(hb_token.has_prefix("hb_"))

    // Push via /api/public/heartbeat/:token (GET, unauthenticated) -> 200
    let (hb1, hb1_data) = @http.get(
      "\{base_url}/api/public/heartbeat/\{hb_token}?status=up&ping=18&msg=cron-ok",
    )
    assert_eq(hb1.code, 200)
    assert_eq(@uptime_server.json_str(parse_obj(hb1_data.text()), "status", ""), "up")

    // Simulate timeout (advance probe clock by 5 minutes) -> flips down + creates auto incident
    let mon_before = app.store.get_monitor_by_id(mon_id).unwrap()
    let future_ms = @plugin_kit.now_ms() + 300_000L
    let (mon_after_timeout, flipped_down, _, inc_opt) = app.probe_and_handle_monitor(
      mon_before,
      now_ms=future_ms,
    )
    assert_true(flipped_down)
    assert_eq(mon_after_timeout.status, "down")
    assert_true(inc_opt is Some(_))
    assert_eq(app.store.count_unresolved_incidents(), 1)

    // Push recovery via POST /api/public/push/:token -> 200, auto-resolves incident!
    let (hb2, hb2_data) = @http.post(
      "\{base_url}/api/public/push/\{hb_token}",
      "{\"status\":\"up\",\"ping\":12,\"msg\":\"recovered\"}",
      headers=json_headers(),
    )
    assert_eq(hb2.code, 200)
    assert_eq(@uptime_server.json_str(parse_obj(hb2_data.text()), "status", ""), "up")
    assert_eq(app.store.count_unresolved_incidents(), 0)
  })
}

///|
async test "logo upload blocks SVG/HTML/JS/spoofed PNG with 400 and serves valid PNG" {
  with_test_server(skip_seed=false, (_app, base_url) => {
    let boundary = "----UptimeTestBoundary999"
    let mk_hdr = () => {
      let h : Map[@http.CaseInsensitiveString, String] = Map([])
      h[@http.CaseInsensitiveString("Authorization")] = "Bearer dta_admin"
      h[@http.CaseInsensitiveString("Content-Type")] = "multipart/form-data; boundary=\{boundary}"
      h
    }

    // 1. Reject .svg -> 400
    let svg_body = build_multipart_file(
      boundary,
      "file",
      "evil.svg",
      "image/svg+xml",
      @utf8.encode("<svg><script>alert(1)</script></svg>"),
    )
    let (r_svg, _) = @http.post(
      "\{base_url}/api/logos",
      svg_body,
      headers=mk_hdr(),
    )
    assert_eq(r_svg.code, 400)

    // 2. Reject .html -> 400
    let html_body = build_multipart_file(
      boundary,
      "file",
      "xss.html",
      "text/html",
      @utf8.encode("<html><script>alert(1)</script></html>"),
    )
    let (r_html, _) = @http.post(
      "\{base_url}/api/logos",
      html_body,
      headers=mk_hdr(),
    )
    assert_eq(r_html.code, 400)

    // 3. Reject .js -> 400
    let js_body = build_multipart_file(
      boundary,
      "file",
      "payload.js",
      "application/javascript",
      @utf8.encode("alert(1)"),
    )
    let (r_js, _) = @http.post(
      "\{base_url}/api/logos",
      js_body,
      headers=mk_hdr(),
    )
    assert_eq(r_js.code, 400)

    // 4. Reject spoofed .png with SVG bytes -> 400
    let spoof_body = build_multipart_file(
      boundary,
      "file",
      "spoof.png",
      "image/png",
      @utf8.encode("<svg onload=\"alert(1)\"></svg>"),
    )
    let (r_spoof, _) = @http.post(
      "\{base_url}/api/logos",
      spoof_body,
      headers=mk_hdr(),
    )
    assert_eq(r_spoof.code, 400)

    // 5. Accept real PNG -> 201 and serve via /api/public/logos/:id
    let ok_body = build_multipart_file(
      boundary,
      "file",
      "brand.png",
      "image/png",
      valid_png_bytes(),
    )
    let (r_ok, ok_data) = @http.post(
      "\{base_url}/api/logos",
      ok_body,
      headers=mk_hdr(),
    )
    assert_eq(r_ok.code, 201)
    let logo_id = match parse_obj(ok_data.text()).get("logo") {
      Some(Object(lm)) => @uptime_server.json_str(lm, "id", "")
      _ => abort("missing logo")
    }
    assert_true(logo_id.has_prefix("logo_"))

    let (pub_res, pub_data) = @http.get(
      "\{base_url}/api/public/logos/\{logo_id}",
    )
    assert_eq(pub_res.code, 200)
    assert_eq(pub_data.binary(), valid_png_bytes())
  })
}

///|
async test "public 90-day status page sanitization, manual incident timeline, exports one-time 404, and SPA static serving" {
  with_test_server(skip_seed=false, (_app, base_url) => {
    // 1. Sanitized public 90-day status page without auth
    let (sp_res, sp_data) = @http.get("\{base_url}/api/public/status/main")
    assert_eq(sp_res.code, 200)
    let sp_obj = parse_obj(sp_data.text())
    assert_eq(@uptime_server.json_str(sp_obj, "slug", ""), "main")
    assert_eq(@uptime_server.json_str(sp_obj, "overallStatus", ""), "operational")
    match sp_obj.get("groups") {
      Some(Array(grps)) => {
        assert_true(grps.length() >= 1)
        match grps[0] {
          Object(g0) =>
            match g0.get("monitors") {
              Some(Array(mons)) =>
                match mons[0] {
                  Object(m0) => {
                    match m0.get("daily90") {
                      Some(Array(d90)) => assert_eq(d90.length(), 90)
                      _ => abort("missing daily90")
                    }
                    // Strict sanitization: internal fields MUST NOT exist
                    assert_false(m0.contains("target"))
                    assert_false(m0.contains("headers"))
                    assert_false(m0.contains("heartbeatToken"))
                    assert_false(m0.contains("lastError"))
                  }
                  _ => abort("invalid monitor")
                }
              _ => abort("missing monitors")
            }
          _ => abort("invalid group")
        }
      }
      _ => abort("missing groups")
    }

    // 2. Manual incident creation & timeline update
    let (inc_res, inc_data) = @http.post(
      "\{base_url}/api/incidents",
      "{\"kind\":\"incident\",\"title\":\"消息队列短暂积压\",\"severity\":\"minor\",\"summary\":\"正在扩容消费者实例\"}",
      headers=json_headers(token="dta_admin"),
    )
    assert_eq(inc_res.code, 201)
    let inc_id = match parse_obj(inc_data.text()).get("incident") {
      Some(Object(im)) => @uptime_server.json_str(im, "id", "")
      _ => abort("missing incident")
    }
    let (upd_res, upd_data) = @http.post(
      "\{base_url}/api/incidents/\{inc_id}/updates",
      "{\"status\":\"resolved\",\"message\":\"扩容完成，积压已清零。\"}",
      headers=json_headers(token="dta_admin"),
    )
    assert_eq(upd_res.code, 201)
    match parse_obj(upd_data.text()).get("incident") {
      Some(Object(im)) => {
        assert_eq(@uptime_server.json_str(im, "status", ""), "resolved")
        match im.get("updates") {
          Some(Array(us)) => assert_eq(us.length(), 2)
          _ => abort("missing updates")
        }
      }
      _ => abort("missing updated incident")
    }

    // 3. POST /api/exports (Base64 .xlsx) -> 60s one-time short link, 2nd GET returns 404!
    let sample_xlsx = Bytes::from_array([b'\x50', b'\x4B', b'\x03', b'\x04', b'\x14', b'\x00'])
    let b64 = @plugin_kit.base64_encode(sample_xlsx)
    let (exp_res, exp_data) = @http.post(
      "\{base_url}/api/exports",
      "{\"filename\":\"uptime-sla.xlsx\",\"contentBase64\":\"\{b64}\"}",
      headers=json_headers(token="dta_member"),
    )
    assert_eq(exp_res.code, 200)
    let token = @uptime_server.json_str(parse_obj(exp_data.text()), "token", "")
    assert_true(token != "")

    let (dl1, dl1_data) = @http.get("\{base_url}/api/downloads/\{token}")
    assert_eq(dl1.code, 200)
    assert_eq(dl1_data.binary(), sample_xlsx)

    // Second GET on consumed one-time short link MUST return 404
    let (dl2, _) = @http.get("\{base_url}/api/downloads/\{token}")
    assert_eq(dl2.code, 404)

    // 4. GET /api/exports/sla-data & POST /api/exports/sla (CSV compatibility)
    let (sla_d_res, sla_d_body) = @http.get(
      "\{base_url}/api/exports/sla-data",
      headers=bearer_headers("dta_member"),
    )
    assert_eq(sla_d_res.code, 200)
    assert_true(sla_d_body.text().contains("mon_demo_portal"))

    let (csv_res, csv_data) = @http.post(
      "\{base_url}/api/exports/sla",
      "{\"format\":\"csv\"}",
      headers=json_headers(token="dta_member"),
    )
    assert_eq(csv_res.code, 200)
    let csv_tok = @uptime_server.json_str(parse_obj(csv_data.text()), "token", "")
    let (csv_dl, csv_text_data) = @http.get("\{base_url}/api/downloads/\{csv_tok}")
    assert_eq(csv_dl.code, 200)
    assert_true(csv_text_data.text().contains("监控名称"))

    // 5. SPA static files & 404 on missing fingerprinted asset
    let (spa_root, spa_body) = @http.get("\{base_url}/apps/uptime/s/main")
    assert_eq(spa_root.code, 200)
    assert_true(spa_body.text().contains("Uptime SPA"))
    let (asset_ok, asset_ok_body) = @http.get(
      "\{base_url}/apps/uptime/assets/app.js",
      headers=Map([(@http.CaseInsensitiveString("Accept-Encoding"), "identity")]),
    )
    assert_eq(asset_ok.code, 200)
    assert_eq(
      asset_ok.headers.get(@http.CaseInsensitiveString("content-encoding")),
      None,
    )
    assert_eq(asset_ok_body.text(), "console.log('uptime');")
    let br_hdrs : Map[@http.CaseInsensitiveString, String] = Map([
      (@http.CaseInsensitiveString("Accept-Encoding"), "gzip, br"),
    ])
    let (asset_br, asset_br_body) = @http.get(
      "\{base_url}/apps/uptime/assets/app.js",
      headers=br_hdrs,
    )
    assert_eq(asset_br.code, 200)
    assert_eq(
      asset_br.headers.get(@http.CaseInsensitiveString("content-encoding")),
      Some("br"),
    )
    assert_eq(
      asset_br.headers.get(@http.CaseInsensitiveString("vary")),
      Some("Accept-Encoding"),
    )
    assert_eq(asset_br_body.text(), "FAKE_BROTLI_BYTES")
    let gz_hdrs : Map[@http.CaseInsensitiveString, String] = Map([
      (@http.CaseInsensitiveString("Accept-Encoding"), "br;q=0, gzip"),
    ])
    let (asset_gz, asset_gz_body) = @http.get(
      "\{base_url}/apps/uptime/assets/app.js",
      headers=gz_hdrs,
    )
    assert_eq(asset_gz.code, 200)
    assert_eq(
      asset_gz.headers.get(@http.CaseInsensitiveString("content-encoding")),
      Some("gzip"),
    )
    assert_eq(
      asset_gz.headers.get(@http.CaseInsensitiveString("vary")),
      Some("Accept-Encoding"),
    )
    assert_true(asset_gz_body.binary().length() > 0)
    let (asset_404, _) = @http.get("\{base_url}/apps/uptime/assets/missing.js")
    assert_eq(asset_404.code, 404)
  })
}
