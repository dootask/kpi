///|
/// Comprehensive unit & HTTP integration tests for Events Registration & Check-in MoonBit Native backend.

///|
async fn with_test_server(
  skip_seed~ : Bool = true,
  f : async (@events_server.AppState, String) -> Unit,
) -> Unit {
  let suffix = @plugin_kit.random_hex(6)
  let base_dir = "/tmp/events-test-\{suffix}"
  let static_dir = "\{base_dir}/public"
  @fs.mkdir(
    "\{static_dir}/assets",
    permission=0o755,
    recursive=true,
    allow_exist=true,
  )
  @fs.write_file(
    "\{static_dir}/index.html",
    b"<!doctype html><html><body>EVENTS_SPA</body></html>",
  )
  @fs.write_file(
    "\{static_dir}/assets/app.js",
    b"console.log('events-plain');",
  )
  @fs.write_file(
    "\{static_dir}/assets/app.js.br",
    b"BR_PRECOMPRESSED_EVENTS",
  )
  @fs.write_file(
    "\{static_dir}/assets/app.js.gz",
    b"\x1f\x8b\x08\x00\x00\x00\x00\x00\x00\x03\x73\x8f\x8a\xf7\xf7\x06\x00\xdd\x3e\x4e\x79\x05\x00\x00\x00",
  )

  let config : @events_server.AppConfig = {
    db_path: "\{base_dir}/events.db",
    static_dir,
    dootask_server: "http://127.0.0.1:9",
    app_id: "events",
    app_secret: "test-secret",
    admin_user_ids: [1],
    skip_seed,
    version: "0.1.0-test",
    dev_bypass_auth: false,
  }

  let app = @events_server.AppState::init(config)
  app.set_auth_hook(
    Some(fn(tok) {
      match tok {
        "admin-tok" =>
          Some({
            userid: 1,
            nickname: "活动管理员",
            email: "admin@test.local",
            avatar: "",
            is_admin: true,
            token: tok,
          })
        "member-tok" =>
          Some({
            userid: 10,
            nickname: "张研发",
            email: "member@test.local",
            avatar: "",
            is_admin: false,
            token: tok,
          })
        "member2-tok" =>
          Some({
            userid: 20,
            nickname: "李测试",
            email: "member2@test.local",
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
test "ticket code normalization extracts code from URL or raw input" {
  assert_eq(@events_server.normalize_ticket_code("evt-ab12cd34"), "EVT-AB12CD34")
  assert_eq(
    @events_server.normalize_ticket_code("https://host.example/apps/events/ticket/EVT-S26A1001?embed=1"),
    "EVT-S26A1001",
  )
  assert_eq(
    @events_server.normalize_ticket_code("/apps/events/ticket/evt-99887766/"),
    "EVT-99887766",
  )
}

///|
async test "seed data initializes 4 events with ticket types, sessions, feedbacks, waitlist and tickets" {
  with_test_server(skip_seed=false, async fn(_app, base_url) {
    let (resp, body) = http_req(
      base_url,
      @http.Get,
      "/api/events",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(resp.code, 200)
    let obj = parse_obj(body)
    match obj.get("events") {
      Some(Array(arr)) => assert_eq(arr.length(), 4)
      _ => fail("expected 4 seeded events")
    }
    // Verify seeded public event includes ticketTypes & sessions
    let (pe_resp, pe_body) = http_req(
      base_url,
      @http.Get,
      "/api/public/events/spring-tech-salon-2026",
    )
    assert_eq(pe_resp.code, 200)
    assert_true(pe_body.contains("VIP 嘉宾票"))
    assert_true(pe_body.contains("普通参会票"))
    assert_true(pe_body.contains("线上直播票"))
    assert_true(pe_body.contains("主论坛：AI 工程化与代码评审实践"))

    // Verify seeded public ticket & certificate for checked-in attendee
    let (t_resp, t_body) = http_req(
      base_url,
      @http.Get,
      "/api/public/tickets/EVT-S26A1001",
    )
    assert_eq(t_resp.code, 200)
    assert_true(t_body.contains("张子昂"))
    assert_true(t_body.contains("\"certificateEligible\":true"))

    let (cert_resp, cert_body) = http_req(
      base_url,
      @http.Get,
      "/api/public/certificates/EVT-S26A1001",
    )
    assert_eq(cert_resp.code, 200)
    assert_true(cert_body.contains("CERT-2026-S26A1001"))

    // Unchecked-in ticket cannot unlock certificate yet
    let (cert_deny, _) = http_req(
      base_url,
      @http.Get,
      "/api/public/certificates/EVT-S26A1004",
    )
    assert_eq(cert_deny.code, 403)
  })
}

///|
async test "full lifecycle: event creation, internal/public registration, waitlist auto-promotion, checkin anti-duplicate, CSV BOM" {
  with_test_server(skip_seed=true, async fn(_app, base_url) {
    let create_payload =
      #|{
      #|  "title": "云原生架构研讨会",
      #|  "slug": "cloud-native-2026",
      #|  "eventType": "seminar",
      #|  "status": "ongoing",
      #|  "startTime": "2026-12-30T14:00",
      #|  "endTime": "2026-12-30T17:00",
      #|  "location": "A座 201",
      #|  "capacity": 2,
      #|  "enableWaitlist": true,
      #|  "requireApproval": false,
      #|  "visibility": "both",
      #|  "customFields": [
      #|    {"id": "track", "label": "方向", "type": "single_select", "required": true, "options": ["后端", "前端"]}
      #|  ]
      #|}
    let (c_resp, c_body) = http_req(
      base_url,
      @http.Post,
      "/api/events",
      headers=auth_headers("admin-tok"),
      body=Some(create_payload),
    )
    assert_eq(c_resp.code, 201)
    let ev_obj = match parse_obj(c_body).get("event") {
      Some(Object(m)) => m
      _ => fail("missing event object")
    }
    let event_id = @events_server.json_str(ev_obj, "id", "")
    assert_true(event_id != "")

    let (r1_resp, r1_body) = http_req(
      base_url,
      @http.Post,
      "/api/events/\{event_id}/register",
      headers=auth_headers("member-tok"),
      body=Some("{\"phone\":\"13800001111\",\"department\":\"研发部\",\"answers\":{\"track\":\"后端\"}}"),
    )
    assert_eq(r1_resp.code, 201)
    let reg1 = match parse_obj(r1_body).get("registration") {
      Some(Object(m)) => m
      _ => fail("missing reg1")
    }
    assert_eq(@events_server.json_str(reg1, "status", ""), "approved")
    let ticket1 = @events_server.json_str(reg1, "ticketCode", "")
    assert_true(ticket1.has_prefix("EVT-"))

    let (r2_resp, r2_body) = http_req(
      base_url,
      @http.Post,
      "/api/public/events/cloud-native-2026/register",
      body=Some("{\"name\":\"外部嘉宾甲\",\"email\":\"g1@ext.local\",\"phone\":\"13900002222\",\"answers\":{\"track\":\"前端\"}}"),
    )
    assert_eq(r2_resp.code, 201)
    let reg2 = match parse_obj(r2_body).get("registration") {
      Some(Object(m)) => m
      _ => fail("missing reg2")
    }
    assert_eq(@events_server.json_str(reg2, "status", ""), "approved")
    let ticket2 = @events_server.json_str(reg2, "ticketCode", "")

    let (r3_resp, r3_body) = http_req(
      base_url,
      @http.Post,
      "/api/public/events/cloud-native-2026/register",
      body=Some("{\"name\":\"候补嘉宾乙\",\"email\":\"g2@ext.local\",\"phone\":\"13900003333\",\"answers\":{\"track\":\"后端\"}}"),
    )
    assert_eq(r3_resp.code, 201)
    let reg3 = match parse_obj(r3_body).get("registration") {
      Some(Object(m)) => m
      _ => fail("missing reg3")
    }
    assert_eq(@events_server.json_str(reg3, "status", ""), "waitlisted")
    assert_eq(@events_server.json_int(reg3, "waitlistPosition", 0), 1)

    let (r4_resp, r4_body) = http_req(
      base_url,
      @http.Post,
      "/api/public/events/cloud-native-2026/register",
      body=Some("{\"name\":\"候补嘉宾丙\",\"email\":\"g3@ext.local\",\"phone\":\"13900004444\",\"answers\":{\"track\":\"后端\"}}"),
    )
    assert_eq(r4_resp.code, 201)
    let reg4 = match parse_obj(r4_body).get("registration") {
      Some(Object(m)) => m
      _ => fail("missing reg4")
    }
    assert_eq(@events_server.json_str(reg4, "status", ""), "waitlisted")
    assert_eq(@events_server.json_int(reg4, "waitlistPosition", 0), 2)

    let (can_resp, can_body) = http_req(
      base_url,
      @http.Post,
      "/api/public/tickets/\{ticket2}/cancel",
    )
    assert_eq(can_resp.code, 200)
    let can_obj = parse_obj(can_body)
    assert_eq(@events_server.json_int(can_obj, "promotedCount", 0), 1)

    let expand_payload =
      #|{
      #|  "title": "云原生架构研讨会",
      #|  "slug": "cloud-native-2026",
      #|  "eventType": "seminar",
      #|  "status": "ongoing",
      #|  "startTime": "2026-12-30T14:00",
      #|  "endTime": "2026-12-30T17:00",
      #|  "location": "A座 201",
      #|  "capacity": 3,
      #|  "enableWaitlist": true,
      #|  "requireApproval": false,
      #|  "visibility": "both",
      #|  "customFields": [
      #|    {"id": "track", "label": "方向", "type": "single_select", "required": true, "options": ["后端", "前端"]}
      #|  ]
      #|}
    let (u_resp, u_body) = http_req(
      base_url,
      @http.Put,
      "/api/events/\{event_id}",
      headers=auth_headers("admin-tok"),
      body=Some(expand_payload),
    )
    assert_eq(u_resp.code, 200)
    assert_eq(@events_server.json_int(parse_obj(u_body), "promotedCount", 0), 1)

    let (ci1_resp, ci1_body) = http_req(
      base_url,
      @http.Post,
      "/api/events/\{event_id}/checkin",
      headers=auth_headers("admin-tok"),
      body=Some("{\"ticketCode\":\"https://example.com/apps/events/ticket/\{ticket1}\"}"),
    )
    assert_eq(ci1_resp.code, 200)
    assert_true(ci1_body.contains("张研发"))

    let (ci2_resp, ci2_body) = http_req(
      base_url,
      @http.Post,
      "/api/events/\{event_id}/checkin",
      headers=auth_headers("admin-tok"),
      body=Some("{\"ticketCode\":\"\{ticket1}\"}"),
    )
    assert_eq(ci2_resp.code, 409)
    assert_true(ci2_body.contains("ALREADY_CHECKED_IN"))

    let (csv_resp, csv_body) = http_req(
      base_url,
      @http.Get,
      "/api/events/\{event_id}/export.csv",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(csv_resp.code, 200)
    assert_true(csv_body.has_prefix("\u{FEFF}"))
    assert_true(csv_body.contains("方向"))
    assert_true(csv_body.contains("票种"))
    assert_true(csv_body.contains("张研发"))

    let (xls_resp, xls_body) = http_req(
      base_url,
      @http.Get,
      "/api/events/\{event_id}/export.xls",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(xls_resp.code, 200)
    assert_true(xls_body.contains("<Workbook"))
    assert_true(xls_body.contains("报名与签到名单"))
    assert_true(xls_body.contains("现场抽奖中奖名单"))

    let (spa_resp, spa_body) = http_req(base_url, @http.Get, "/wall/cloud-native-2026")
    assert_eq(spa_resp.code, 200)
    assert_true(spa_body.contains("EVENTS_SPA"))

    let br_h : Map[@http.CaseInsensitiveString, String] = Map([])
    br_h["Accept-Encoding"] = "br"
    let (br_resp, br_body) = http_req(
      base_url,
      @http.Get,
      "/assets/app.js",
      headers=br_h,
    )
    assert_eq(br_resp.code, 200)
    assert_eq(br_body, "BR_PRECOMPRESSED_EVENTS")
  })
}

///|
async test "multi-ticket independent capacity/waitlist, breakout sessions, companions, self-lookup/cancel, certificate, feedback, reminder & lottery" {
  with_test_server(skip_seed=true, async fn(app, base_url) {
    // 1. Create event with 2 ticket types (VIP cap=1, Standard cap=2) & 2 sessions (ses1 cap=2, ses2 cap=10)
    let create_payload =
      #|{
      #|  "title": "年度技术峰会 2026",
      #|  "slug": "tech-summit-2026",
      #|  "eventType": "launch",
      #|  "status": "ongoing",
      #|  "startTime": "2026-12-29T18:00",
      #|  "endTime": "2026-12-29T21:00",
      #|  "location": "国际中心 A 厅",
      #|  "capacity": 3,
      #|  "enableWaitlist": true,
      #|  "requireApproval": false,
      #|  "visibility": "both",
      #|  "reminderHours": 2,
      #|  "reminderDialogId": 0,
      #|  "enableFeedback": true,
      #|  "enableCertificate": true,
      #|  "certificateIssuer": "技术峰会组委会",
      #|  "ticketTypes": [
      #|    {"id": "tt_vip", "name": "VIP 嘉宾票", "priceLabel": "特邀", "benefits": "前排席位", "color": "#C98419", "capacity": 1, "isActive": true},
      #|    {"id": "tt_std", "name": "普通参会票", "priceLabel": "免费", "benefits": "全天通行", "color": "#347D1A", "capacity": 2, "isActive": true},
      #|    {"id": "tt_off", "name": "停售测试票", "priceLabel": "¥99", "benefits": "", "color": "#8A63D2", "capacity": 10, "isActive": false}
      #|  ],
      #|  "sessions": [
      #|    {"id": "ses_a", "title": "分会场 A（限 2 人）", "timeRange": "18:30-19:30", "roomOrLink": "A101", "speaker": "张老师", "capacity": 2},
      #|    {"id": "ses_b", "title": "分会场 B（限 10 人）", "timeRange": "19:40-20:40", "roomOrLink": "B202", "speaker": "李老师", "capacity": 10}
      #|  ]
      #|}
    let (c_resp, c_body) = http_req(
      base_url,
      @http.Post,
      "/api/events",
      headers=auth_headers("admin-tok"),
      body=Some(create_payload),
    )
    assert_eq(c_resp.code, 201)
    let ev_obj = match parse_obj(c_body).get("event") {
      Some(Object(m)) => m
      _ => fail("missing event")
    }
    let event_id = @events_server.json_str(ev_obj, "id", "")
    let wall_key = @events_server.json_str(ev_obj, "wallKey", "")
    assert_true(wall_key != "")

    // 2. Inactive ticket type rejected
    let (off_resp, off_body) = http_req(
      base_url,
      @http.Post,
      "/api/public/events/tech-summit-2026/register",
      body=Some("{\"name\":\"停售测试\",\"phone\":\"13000000001\",\"ticketTypeId\":\"tt_off\"}"),
    )
    assert_eq(off_resp.code, 400)
    assert_true(off_body.contains("TICKET_TYPE_INACTIVE"))

    // 3. Companion batch > 4 rejected
    let (too_many_resp, too_many_body) = http_req(
      base_url,
      @http.Post,
      "/api/public/events/tech-summit-2026/register",
      body=Some("{\"name\":\"主报\",\"phone\":\"13000000002\",\"ticketTypeId\":\"tt_std\",\"companions\":[{\"name\":\"A\"},{\"name\":\"B\"},{\"name\":\"C\"},{\"name\":\"D\"},{\"name\":\"E\"}]}"),
    )
    assert_eq(too_many_resp.code, 400)
    assert_true(too_many_body.contains("TOO_MANY_COMPANIONS"))

    // 4. Companion batch registration: primary (VIP, cap 1 -> approved) + companion1 (VIP -> waitlisted #1) + companion2 (Standard, cap 2 -> approved)
    let batch_payload =
      #|{
      #|  "name": "陈主报",
      #|  "phone": "13899990001",
      #|  "email": "chen@summit.test",
      #|  "company": "星图科技",
      #|  "ticketTypeId": "tt_vip",
      #|  "sessionIds": ["ses_a", "ses_b"],
      #|  "companions": [
      #|    {"name": "林同行VIP", "phone": "13899990002", "ticketTypeId": "tt_vip", "sessionIds": ["ses_b"]},
      #|    {"name": "周同行普通", "phone": "13899990003", "ticketTypeId": "tt_std", "sessionIds": ["ses_a"]}
      #|  ]
      #|}
    let (b_resp, b_body) = http_req(
      base_url,
      @http.Post,
      "/api/public/events/tech-summit-2026/register",
      body=Some(batch_payload),
    )
    assert_eq(b_resp.code, 201)
    let b_obj = parse_obj(b_body)
    let group_code = @events_server.json_str(b_obj, "groupCode", "")
    assert_true(group_code.has_prefix("GRP-"))
    let regs = match b_obj.get("registrations") {
      Some(Array(arr)) => arr
      _ => fail("expected registrations array")
    }
    assert_eq(regs.length(), 3)
    let r0 = match regs[0] { Object(m) => m; _ => fail("r0") }
    let r1 = match regs[1] { Object(m) => m; _ => fail("r1") }
    let r2 = match regs[2] { Object(m) => m; _ => fail("r2") }
    assert_eq(@events_server.json_str(r0, "status", ""), "approved")
    assert_eq(@events_server.json_str(r1, "status", ""), "waitlisted")
    assert_eq(@events_server.json_int(r1, "waitlistPosition", 0), 1)
    assert_eq(@events_server.json_str(r2, "status", ""), "approved")
    let r0_id = @events_server.json_str(r0, "id", "")
    let r2_ticket = @events_server.json_str(r2, "ticketCode", "")
    assert_true(r2_ticket.has_prefix("EVT-"))

    // 5. Session A is now full (2/2: r0 + r2). Trying to register into Session A returns 409 SESSION_FULL!
    let (ses_full_resp, ses_full_body) = http_req(
      base_url,
      @http.Post,
      "/api/public/events/tech-summit-2026/register",
      body=Some("{\"name\":\"吴参会\",\"phone\":\"13899990004\",\"ticketTypeId\":\"tt_std\",\"sessionIds\":[\"ses_a\"]}"),
    )
    assert_eq(ses_full_resp.code, 409)
    assert_true(ses_full_body.contains("SESSION_FULL"))

    // Register into Session B succeeds (Standard 2/2)
    let (ok_ses_resp, ok_ses_body) = http_req(
      base_url,
      @http.Post,
      "/api/public/events/tech-summit-2026/register",
      body=Some("{\"name\":\"吴参会\",\"phone\":\"13899990004\",\"ticketTypeId\":\"tt_std\",\"sessionIds\":[\"ses_b\"]}"),
    )
    assert_eq(ok_ses_resp.code, 201)
    let reg_wu = match parse_obj(ok_ses_body).get("registration") {
      Some(Object(m)) => m
      _ => fail("missing wu")
    }
    let ticket_wu = @events_server.json_str(reg_wu, "ticketCode", "")

    // Register another Standard -> waitlisted #1 in Standard pool (independent from VIP waitlist)
    let (std_wl_resp, std_wl_body) = http_req(
      base_url,
      @http.Post,
      "/api/public/events/tech-summit-2026/register",
      body=Some("{\"name\":\"赵普通候补\",\"phone\":\"13899990005\",\"ticketTypeId\":\"tt_std\",\"sessionIds\":[\"ses_b\"]}"),
    )
    assert_eq(std_wl_resp.code, 201)
    let reg_zhao = match parse_obj(std_wl_body).get("registration") {
      Some(Object(m)) => m
      _ => fail("missing zhao")
    }
    assert_eq(@events_server.json_str(reg_zhao, "status", ""), "waitlisted")
    assert_eq(@events_server.json_int(reg_zhao, "waitlistPosition", 0), 1)

    // 6. Self-service ticket lookup by primary phone returns ALL 3 group registrations
    let (lk_resp, lk_body) = http_req(
      base_url,
      @http.Post,
      "/api/public/events/tech-summit-2026/lookup",
      body=Some("{\"contact\":\"13899990001\"}"),
    )
    assert_eq(lk_resp.code, 200)
    match parse_obj(lk_body).get("registrations") {
      Some(Array(arr)) => assert_eq(arr.length(), 3)
      _ => fail("expected 3 group registrations from lookup")
    }

    // 7. Self-cancel primary VIP (r0) -> promotes VIP waitlist (r1 林同行VIP), does NOT touch Standard waitlist (赵普通候补)!
    let (sc_resp, sc_body) = http_req(
      base_url,
      @http.Post,
      "/api/public/events/tech-summit-2026/self-cancel",
      body=Some("{\"registrationId\":\"\{r0_id}\",\"contact\":\"13899990001\"}"),
    )
    assert_eq(sc_resp.code, 200)
    let sc_obj = parse_obj(sc_body)
    assert_eq(@events_server.json_int(sc_obj, "promotedCount", 0), 1)
    assert_true(sc_body.contains("林同行VIP"))
    assert_true(!sc_body.contains("赵普通候补"))

    // 8. Check in 周同行普通 (r2) and 吴参会 -> unlock certificate & submit feedback
    let (ci_r2, _) = http_req(
      base_url,
      @http.Post,
      "/api/events/\{event_id}/checkin",
      headers=auth_headers("admin-tok"),
      body=Some("{\"ticketCode\":\"\{r2_ticket}\"}"),
    )
    assert_eq(ci_r2.code, 200)
    let (ci_wu, _) = http_req(
      base_url,
      @http.Post,
      "/api/events/\{event_id}/checkin",
      headers=auth_headers("admin-tok"),
      body=Some("{\"ticketCode\":\"\{ticket_wu}\"}"),
    )
    assert_eq(ci_wu.code, 200)

    let (cert_ok, cert_body) = http_req(
      base_url,
      @http.Get,
      "/api/public/certificates/\{r2_ticket}",
    )
    assert_eq(cert_ok.code, 200)
    assert_true(cert_body.contains("CERT-2026-"))
    assert_true(cert_body.contains("技术峰会组委会"))

    // Submit 5-star and 4-star feedbacks -> average 4.5
    let (fb1, _) = http_req(
      base_url,
      @http.Post,
      "/api/public/tickets/\{r2_ticket}/feedback",
      body=Some("{\"rating\":5,\"comment\":\"非常棒的峰会！\"}"),
    )
    assert_eq(fb1.code, 200)
    let (fb2, fb2_body) = http_req(
      base_url,
      @http.Post,
      "/api/public/tickets/\{ticket_wu}/feedback",
      body=Some("{\"rating\":4,\"comment\":\"内容干货满满\"}"),
    )
    assert_eq(fb2.code, 200)
    assert_true(fb2_body.contains("\"averageRating\":4.5"))
    assert_true(fb2_body.contains("\"count\":2"))

    // 9. Welcome Wall returns 2 checked-in guests without leaking phone/email
    let (wall_resp, wall_body) = http_req(
      base_url,
      @http.Get,
      "/api/public/events/tech-summit-2026/wall?key=\{wall_key}",
    )
    assert_eq(wall_resp.code, 200)
    assert_true(wall_body.contains("周同行普通"))
    assert_true(wall_body.contains("吴参会"))
    assert_true(!wall_body.contains("13899990003"))
    assert_true(wall_body.contains("\"canDraw\":true"))

    // 10. Lucky Draw anti-duplicate persistence (2 checked-in candidates -> draw 1, draw 1, 3rd draw returns 400 NO_ELIGIBLE_CANDIDATES)
    let (lot1, lot1_body) = http_req(
      base_url,
      @http.Post,
      "/api/events/\{event_id}/lottery/draw",
      headers=auth_headers("admin-tok"),
      body=Some("{\"prizeName\":\"一等奖\",\"drawCount\":1,\"poolMode\":\"checked_in\",\"excludePrevious\":true}"),
    )
    assert_eq(lot1.code, 201)
    assert_true(lot1_body.contains("一等奖"))

    // Second draw via public wallKey endpoint
    let (lot2, lot2_body) = http_req(
      base_url,
      @http.Post,
      "/api/public/events/tech-summit-2026/lottery/draw",
      body=Some("{\"wallKey\":\"\{wall_key}\",\"prizeName\":\"二等奖\",\"drawCount\":1,\"poolMode\":\"checked_in\",\"excludePrevious\":true}"),
    )
    assert_eq(lot2.code, 201)
    assert_true(lot2_body.contains("二等奖"))

    // Third draw with excludePrevious=true -> pool exhausted!
    let (lot3, lot3_body) = http_req(
      base_url,
      @http.Post,
      "/api/events/\{event_id}/lottery/draw",
      headers=auth_headers("admin-tok"),
      body=Some("{\"prizeName\":\"三等奖\",\"drawCount\":1,\"poolMode\":\"checked_in\",\"excludePrevious\":true}"),
    )
    assert_eq(lot3.code, 400)
    assert_true(lot3_body.contains("NO_ELIGIBLE_CANDIDATES"))

    // 11. Manual reminder trigger (graceful fallback) & periodic scan deduplication
    let (rem_resp, rem_body) = http_req(
      base_url,
      @http.Post,
      "/api/events/\{event_id}/send-reminder",
      headers=auth_headers("admin-tok"),
      body=Some("{\"customNote\":\"请提前15分钟到场\"}"),
    )
    assert_eq(rem_resp.code, 200)
    assert_true(rem_body.contains("degraded"))

    // Run periodic scan at 17:00 PRC (1 hour before 18:00 start_time, within 2h lead window)
    let scan_ts = @events_server.parse_event_time_ms("2026-12-29T17:00").unwrap()
    let sent1 = app.run_reminder_scan(now_ms=scan_ts)
    assert_eq(sent1, 1)
    // Second scan must NOT re-send because reminded_at is recorded!
    let sent2 = app.run_reminder_scan(now_ms=scan_ts + 60_000L)
    assert_eq(sent2, 0)
  })
}

///|
async test "idempotent SQLite migration upgrades legacy 0.1.0 database without losing existing records" {
  let suffix = @plugin_kit.random_hex(6)
  let base_dir = "/tmp/events-legacy-mig-\{suffix}"
  @fs.mkdir(base_dir, permission=0o755, recursive=true, allow_exist=true)
  let db_path = "\{base_dir}/events.db"

  // Create a genuine legacy 0.1.0 SQLite DB with old schema & old data
  let legacy_conn = @sqlite3.Connection::open(db_path)
  let legacy_sql =
    #|CREATE TABLE events (
    #|  id TEXT PRIMARY KEY,
    #|  slug TEXT NOT NULL UNIQUE,
    #|  title TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  event_type TEXT NOT NULL DEFAULT 'salon',
    #|  status TEXT NOT NULL DEFAULT 'published',
    #|  start_time TEXT NOT NULL,
    #|  end_time TEXT NOT NULL,
    #|  location TEXT NOT NULL DEFAULT '',
    #|  online_url TEXT NOT NULL DEFAULT '',
    #|  cover_color TEXT NOT NULL DEFAULT '#347D1A',
    #|  cover_image TEXT NOT NULL DEFAULT '',
    #|  organizer_userid INTEGER NOT NULL DEFAULT 0,
    #|  organizer_name TEXT NOT NULL DEFAULT '',
    #|  organizer_avatar TEXT NOT NULL DEFAULT '',
    #|  capacity INTEGER NOT NULL DEFAULT 0,
    #|  enable_waitlist INTEGER NOT NULL DEFAULT 1,
    #|  require_approval INTEGER NOT NULL DEFAULT 0,
    #|  visibility TEXT NOT NULL DEFAULT 'both',
    #|  custom_fields_json TEXT NOT NULL DEFAULT '[]',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|CREATE TABLE registrations (
    #|  id TEXT PRIMARY KEY,
    #|  event_id TEXT NOT NULL,
    #|  source TEXT NOT NULL DEFAULT 'public',
    #|  userid INTEGER NOT NULL DEFAULT 0,
    #|  name TEXT NOT NULL,
    #|  email TEXT NOT NULL DEFAULT '',
    #|  phone TEXT NOT NULL DEFAULT '',
    #|  department TEXT NOT NULL DEFAULT '',
    #|  company TEXT NOT NULL DEFAULT '',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  answers_json TEXT NOT NULL DEFAULT '{}',
    #|  status TEXT NOT NULL DEFAULT 'approved',
    #|  waitlist_position INTEGER NOT NULL DEFAULT 0,
    #|  ticket_code TEXT NOT NULL DEFAULT '',
    #|  checked_in INTEGER NOT NULL DEFAULT 0,
    #|  checked_in_at INTEGER NOT NULL DEFAULT 0,
    #|  checked_in_by INTEGER NOT NULL DEFAULT 0,
    #|  checked_in_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|CREATE TABLE meta_flags (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    #|INSERT INTO meta_flags VALUES ('seeded_v1', '1');
    #|INSERT INTO events VALUES ('evt_salon_2026','spring-tech-salon-2026','老版本沙龙','','salon','ongoing','2026-12-29T14:00','2026-12-29T17:30','3F','','','#347D1A',1,'林清风','',5,1,0,'both','[]',1,1000,1000);
    #|INSERT INTO events VALUES ('evt_custom_legacy','legacy-event','客户自定义老活动','老描述','seminar','published','2027-02-01T10:00','2027-02-01T12:00','会议室','','','#2F7AE5',1,'管理员','',20,1,0,'both','[]',1,1000,1000);
    #|INSERT INTO registrations VALUES ('reg_legacy_1','evt_custom_legacy','public',0,'老参会人','old@test.local','13900009999','技术部','老公司','','{}','approved',0,'EVT-OLD12345',1,2000,1,'管理员',1000,2000);
  let mut rem : StringView = legacy_sql[:]
  while true {
    match legacy_conn.prepare_next(rem) {
      None => break
      Some((stmt, rest)) => {
        while stmt.step() { () }
        stmt.finalize()
        rem = rest
      }
    }
  }
  legacy_conn.close()

  // Re-open with upgraded Store::open (first migration) and again (idempotency check)
  let store1 = @events_server.Store::open(db_path, skip_seed=false)
  let legacy_ev = store1.get_event_by_id("evt_custom_legacy")
  assert_true(legacy_ev is Some(_))
  let legacy_reg = store1.get_registration_by_ticket("EVT-OLD12345")
  assert_true(legacy_reg is Some(_))
  // Demo event evt_salon_2026 should have been enriched with ticket types & sessions
  assert_eq(store1.list_ticket_types("evt_salon_2026").length(), 3)
  assert_eq(store1.list_event_sessions("evt_salon_2026").length(), 3)
  store1.close()

  // Second open must remain completely idempotent (no duplicate ticket types / errors)
  let store2 = @events_server.Store::open(db_path, skip_seed=false)
  assert_eq(store2.list_ticket_types("evt_salon_2026").length(), 3)
  assert_eq(store2.list_event_sessions("evt_salon_2026").length(), 3)
  assert_true(store2.get_registration_by_ticket("EVT-OLD12345") is Some(_))
  store2.close()
}

///|
fn assert_valid_search_entry(entry : Json) -> Unit raise {
  let m = match entry {
    Object(obj) => obj
    _ => fail("search entry must be an object")
  }
  let id = @events_server.json_str(m, "id", "")
  let title = @events_server.json_str(m, "title", "")
  let activity = @events_server.json_str(m, "activity", "")
  assert_true(id != "")
  assert_true(title != "")
  assert_true(activity != "")
  match m.get("tags") {
    Some(Array(tags)) => {
      assert_true(tags.length() <= 3)
      for t in tags {
        match t {
          Object(tm) => {
            let name = @events_server.json_str(tm, "name", "")
            let tone = @events_server.json_str(tm, "tone", "")
            assert_true(name != "")
            assert_true(
              tone == "success" ||
              tone == "danger" ||
              tone == "warning" ||
              tone == "info" ||
              tone == "muted",
            )
          }
          _ => fail("tag must be an object")
        }
      }
    }
    _ => fail("entry missing tags array")
  }
  match m.get("open") {
    Some(Object(om)) => {
      assert_eq(@events_server.json_str(om, "key", ""), "home")
      match om.get("query") {
        Some(Object(qm)) =>
          qm.each((_k, v) => {
            match v {
              String(_) | Number(_, ..) | True | False => ()
              _ => fail("open.query values must be flat primitives")
            }
          })
        _ => fail("open.query must be an object")
      }
    }
    _ => fail("entry missing open object")
  }
}

///|
async test "unified-search: auth, empty term, q fallback, multi-entity hits, zh/en tags, and pagination" {
  with_test_server(skip_seed=false, async fn(_app, base_url) {
    // 1. Unauthenticated & invalid token -> 401
    let (unauth_resp, _) = http_req(
      base_url,
      @http.Get,
      "/api/unified-search?term=2026",
    )
    assert_eq(unauth_resp.code, 401)
    let (bad_resp, _) = http_req(
      base_url,
      @http.Get,
      "/api/unified-search?term=2026",
      headers=auth_headers("invalid-token"),
    )
    assert_eq(bad_resp.code, 401)

    // 2. Empty term -> empty entries, isPaginated=false, cursor=null
    let (empty_resp, empty_body) = http_req(
      base_url,
      @http.Get,
      "/api/unified-search?term=",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(empty_resp.code, 200)
    let empty_obj = parse_obj(empty_body)
    match empty_obj.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => fail("expected entries array")
    }
    assert_eq(@events_server.json_bool(empty_obj, "isPaginated", true), false)
    assert_true(empty_obj.get("cursor") is Some(Null))

    // 3. Event hit via `term` (and `q` fallback) with zh tags
    let zh_h = auth_headers("admin-tok")
    zh_h["Accept-Language"] = "zh-CN,zh;q=0.9"
    let (ev_resp, ev_body) = http_req(
      base_url,
      @http.Get,
      "/api/unified-search?term=%E6%B2%99%E9%BE%99",
      headers=zh_h,
    )
    assert_eq(ev_resp.code, 200)
    let ev_obj = parse_obj(ev_body)
    let ev_entries = match ev_obj.get("entries") {
      Some(Array(arr)) => arr
      _ => fail("expected entries")
    }
    assert_true(ev_entries.length() >= 1)
    for e in ev_entries {
      assert_valid_search_entry(e)
    }
    assert_true(ev_body.contains("evt_salon_2026"))
    assert_true(ev_body.contains("进行中"))

    // `q` fallback & Accept-Language: en
    let en_h = auth_headers("admin-tok")
    en_h["Accept-Language"] = "en-US,en;q=0.9"
    let (en_resp, en_body) = http_req(
      base_url,
      @http.Get,
      "/api/unified-search?q=%E6%B2%99%E9%BE%99",
      headers=en_h,
    )
    assert_eq(en_resp.code, 200)
    assert_true(en_body.contains("Ongoing"))
    assert_true(en_body.contains("Salon"))

    // 4. Session hit (speaker "林若微" in ses_salon_2)
    let (ses_resp, ses_body) = http_req(
      base_url,
      @http.Get,
      "/api/unified-search?term=%E6%9E%97%E8%8B%A5%E5%BE%AE",
      headers=zh_h,
    )
    assert_eq(ses_resp.code, 200)
    let ses_entries = match parse_obj(ses_body).get("entries") {
      Some(Array(arr)) => arr
      _ => fail("expected session entries")
    }
    assert_eq(ses_entries.length(), 1)
    assert_valid_search_entry(ses_entries[0])
    assert_true(ses_body.contains("\"session_id\":\"ses_salon_2\""))
    assert_true(ses_body.contains("\"event_id\":\"evt_salon_2026\""))
    assert_true(ses_body.contains("分会场"))

    // 5. Registration hit (ticket code EVT-S26A1001 for admin)
    let (reg_resp, reg_body) = http_req(
      base_url,
      @http.Get,
      "/api/unified-search?term=EVT-S26A1001",
      headers=en_h,
    )
    assert_eq(reg_resp.code, 200)
    let reg_entries = match parse_obj(reg_body).get("entries") {
      Some(Array(arr)) => arr
      _ => fail("expected reg entries")
    }
    assert_eq(reg_entries.length(), 1)
    assert_valid_search_entry(reg_entries[0])
    assert_true(reg_body.contains("张子昂"))
    assert_true(reg_body.contains("Registration"))
    assert_true(reg_body.contains("Checked In"))
    assert_true(reg_body.contains("\"reg_id\":\"reg_seed_101\""))

    // 6. Pagination cursor & limit clamping (term=202 matches all 4 seeded events: 2026 & 2027)
    let (p1_resp, p1_body) = http_req(
      base_url,
      @http.Get,
      "/api/unified-search?term=202&limit=2&cursor=0",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(p1_resp.code, 200)
    let p1_obj = parse_obj(p1_body)
    let p1_entries = match p1_obj.get("entries") {
      Some(Array(arr)) => arr
      _ => fail("p1 entries")
    }
    assert_eq(p1_entries.length(), 2)
    assert_eq(@events_server.json_bool(p1_obj, "isPaginated", false), true)
    assert_eq(@events_server.json_str(p1_obj, "cursor", ""), "2")

    // Next page (cursor=2 -> remaining 2 events, no more pages)
    let (p2_resp, p2_body) = http_req(
      base_url,
      @http.Get,
      "/api/unified-search?term=202&limit=2&cursor=2",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(p2_resp.code, 200)
    let p2_obj = parse_obj(p2_body)
    let p2_entries = match p2_obj.get("entries") {
      Some(Array(arr)) => arr
      _ => fail("p2 entries")
    }
    assert_eq(p2_entries.length(), 2)
    assert_eq(@events_server.json_bool(p2_obj, "isPaginated", true), false)
    assert_true(p2_obj.get("cursor") is Some(Null))

    // Out-of-bounds cursor returns empty + cursor null
    let (p_end_resp, p_end_body) = http_req(
      base_url,
      @http.Get,
      "/api/unified-search?term=202&limit=5&cursor=999",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(p_end_resp.code, 200)
    let p_end_obj = parse_obj(p_end_body)
    assert_eq(@events_server.json_bool(p_end_obj, "isPaginated", true), false)
    assert_true(p_end_obj.get("cursor") is Some(Null))

    // limit=0 clamps to 1
    let (clamp_resp, clamp_body) = http_req(
      base_url,
      @http.Get,
      "/api/unified-search?term=202&limit=0",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(clamp_resp.code, 200)
    match parse_obj(clamp_body).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 1)
      _ => fail("expected 1 clamped entry")
    }
  })
}

///|
async test "unified-search: strict visibility filtering for draft events and registrations" {
  with_test_server(skip_seed=true, async fn(_app, base_url) {
    // 1. Admin creates a draft event with a breakout session
    let draft_payload =
      #|{
      #|  "title": "机密战略闭门草稿会",
      #|  "slug": "secret-draft-summit",
      #|  "eventType": "seminar",
      #|  "status": "draft",
      #|  "startTime": "2027-03-01T10:00",
      #|  "endTime": "2027-03-01T12:00",
      #|  "location": "董事会议室",
      #|  "visibility": "internal",
      #|  "sessions": [
      #|    {"id": "ses_secret", "title": "机密议程Alpha", "speaker": "保密讲师", "timeRange": "10:00-11:00"}
      #|  ]
      #|}
    let (d_resp, _) = http_req(
      base_url,
      @http.Post,
      "/api/events",
      headers=auth_headers("admin-tok"),
      body=Some(draft_payload),
    )
    assert_eq(d_resp.code, 201)

    // 2. Admin creates a published event; member-tok (uid=10) and member2-tok (uid=20) both register
    let pub_payload =
      #|{
      #|  "title": "全员工程文化交流会",
      #|  "slug": "eng-culture-2026",
      #|  "eventType": "salon",
      #|  "status": "published",
      #|  "startTime": "2027-03-05T14:00",
      #|  "endTime": "2027-03-05T16:00",
      #|  "location": "报告厅",
      #|  "visibility": "both"
      #|}
    let (p_resp, p_body) = http_req(
      base_url,
      @http.Post,
      "/api/events",
      headers=auth_headers("admin-tok"),
      body=Some(pub_payload),
    )
    assert_eq(p_resp.code, 201)
    let pub_id = match parse_obj(p_body).get("event") {
      Some(Object(m)) => @events_server.json_str(m, "id", "")
      _ => fail("missing pub event")
    }

    let (m1_reg_resp, _) = http_req(
      base_url,
      @http.Post,
      "/api/events/\{pub_id}/register",
      headers=auth_headers("member-tok"),
      body=Some("{\"company\":\"内部研发组\",\"notes\":\"TOKEN_ALPHA_M1\"}"),
    )
    assert_eq(m1_reg_resp.code, 201)

    let (m2_reg_resp, _) = http_req(
      base_url,
      @http.Post,
      "/api/events/\{pub_id}/register",
      headers=auth_headers("member2-tok"),
      body=Some("{\"company\":\"质量保障组\",\"notes\":\"TOKEN_BETA_M2\"}"),
    )
    assert_eq(m2_reg_resp.code, 201)

    // 3. Admin CAN see draft event & draft session
    let (adm_draft_resp, adm_draft_body) = http_req(
      base_url,
      @http.Get,
      "/api/unified-search?term=%E6%9C%BA%E5%AF%86",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(adm_draft_resp.code, 200)
    match parse_obj(adm_draft_body).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 2) // draft event + draft session
      _ => fail("admin should see draft event and session")
    }

    // 4. Regular member CANNOT see admin's draft event or draft session
    let (mem_draft_resp, mem_draft_body) = http_req(
      base_url,
      @http.Get,
      "/api/unified-search?term=%E6%9C%BA%E5%AF%86",
      headers=auth_headers("member-tok"),
    )
    assert_eq(mem_draft_resp.code, 200)
    match parse_obj(mem_draft_body).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => fail("member must not see draft event")
    }

    // 5. Regular member CAN see their own registration (tab=my)
    let (m1_self_resp, m1_self_body) = http_req(
      base_url,
      @http.Get,
      "/api/unified-search?term=TOKEN_ALPHA_M1",
      headers=auth_headers("member-tok"),
    )
    assert_eq(m1_self_resp.code, 200)
    match parse_obj(m1_self_body).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 1)
      _ => fail("member1 should see own registration")
    }
    assert_true(m1_self_body.contains("\"tab\":\"my\""))

    // 6. Regular member CANNOT see member2's registration!
    let (m1_other_resp, m1_other_body) = http_req(
      base_url,
      @http.Get,
      "/api/unified-search?term=TOKEN_BETA_M2",
      headers=auth_headers("member-tok"),
    )
    assert_eq(m1_other_resp.code, 200)
    match parse_obj(m1_other_body).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => fail("member1 must not see member2 registration")
    }

    // 7. Admin CAN see member2's registration (tab=events)
    let (adm_m2_resp, adm_m2_body) = http_req(
      base_url,
      @http.Get,
      "/api/unified-search?term=TOKEN_BETA_M2",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(adm_m2_resp.code, 200)
    match parse_obj(adm_m2_body).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 1)
      _ => fail("admin should see member2 registration")
    }
    assert_true(adm_m2_body.contains("\"tab\":\"events\""))
  })
}
