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
fn test_admin() -> @bookings_server.AuthUser {
  {
    userid: 1,
    nickname: "管理员张明",
    email: "admin@dootask.local",
    avatar: "",
    is_admin: true,
    token: "admin-token",
  }
}

///|
fn test_host_b() -> @bookings_server.AuthUser {
  {
    userid: 2,
    nickname: "顾问李华",
    email: "lihua@dootask.local",
    avatar: "",
    is_admin: false,
    token: "host-b-token",
  }
}

///|
fn install_test_hooks(
  app : @bookings_server.AppState,
  sent : Array[(Int32, String)],
) -> Unit {
  app.set_auth_hook(
    Some(tok => {
      if tok == "admin-token" {
        Some(test_admin())
      } else if tok == "host-b-token" {
        Some(test_host_b())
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
  app.set_badge_hook(Some((_, _) => ()))
}

///|
async fn with_test_server(
  skip_seed~ : Bool = false,
  static_dir? : String,
  run : async (@bookings_server.AppState, String, Array[(Int32, String)]) -> Unit,
) -> Unit {
  let tmp = @fs.tmpdir(prefix="bookings_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })

  let sdir = match static_dir {
    Some(d) => d
    None => "\{tmp}/public"
  }
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir("\{sdir}/assets", permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file(
    "\{sdir}/index.html",
    "<!doctype html><html><body>Bookings SPA</body></html>",
  )
  @fs.write_file("\{sdir}/assets/app.js", "console.log('ok');")

  let config : @bookings_server.AppConfig = {
    db_path: "\{tmp}/bookings.db",
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "bookings",
    app_secret: "",
    admin_user_ids: [1],
    default_timezone: "Asia/Shanghai",
    skip_seed,
    dev_bypass_auth: false,
  }
  let app = @bookings_server.AppState::init(config)
  defer app.close()
  let sent : Array[(Int32, String)] = []
  install_test_hooks(app, sent)

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  defer srv.close()
  let base_url = "http://127.0.0.1:\{srv.addr.port()}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))
    run(app, base_url, sent)
  })
}

///|
test "timezone offsets (fixed + DST) and conflict-free slot calculation" {
  // Asia/Shanghai (+8): 2027-01-04 10:00 -> 2027-01-04T02:00:00.000Z
  let sh_ms = @bookings_server.zoned_local_to_utc_ms(
    "2027-01-04",
    "10:00",
    timezone="Asia/Shanghai",
  )
  assert_eq(@plugin_kit.format_iso_ms(sh_ms), "2027-01-04T02:00:00.000Z")

  // America/New_York winter EST (-5): 2027-01-04 10:00 -> 2027-01-04T15:00:00.000Z
  let ny_winter = @bookings_server.zoned_local_to_utc_ms(
    "2027-01-04",
    "10:00",
    timezone="America/New_York",
  )
  assert_eq(@plugin_kit.format_iso_ms(ny_winter), "2027-01-04T15:00:00.000Z")

  // America/New_York summer EDT (-4): 2027-07-05 10:00 -> 2027-07-05T14:00:00.000Z
  let ny_summer = @bookings_server.zoned_local_to_utc_ms(
    "2027-07-05",
    "10:00",
    timezone="America/New_York",
  )
  assert_eq(@plugin_kit.format_iso_ms(ny_summer), "2027-07-05T14:00:00.000Z")

  // Europe/London summer BST (+1): 2027-07-05 10:00 -> 2027-07-05T09:00:00.000Z
  let lon_summer = @bookings_server.zoned_local_to_utc_ms(
    "2027-07-05",
    "10:00",
    timezone="Europe/London",
  )
  assert_eq(@plugin_kit.format_iso_ms(lon_summer), "2027-07-05T09:00:00.000Z")

  // Slot engine: excludes minNotice, direct overlap, after-buffer, exceptions, and daily limit
  let monday = "2027-01-04"
  let now_ms = @bookings_server.zoned_local_to_utc_ms(
    monday,
    "08:00",
    timezone="Asia/Shanghai",
  )
  let exist_start = @bookings_server.zoned_local_to_utc_ms(
    monday,
    "10:00",
    timezone="Asia/Shanghai",
  )
  let exist_end = exist_start + 30L * 60_000L
  let existing : Array[@bookings_server.ExistingBookingInterval] = [
    {
      id: "b1",
      start_time: @plugin_kit.format_iso_ms(exist_start),
      end_time: @plugin_kit.format_iso_ms(exist_end),
      buffer_before_minutes: 0,
      buffer_after_minutes: 15,
      status: "confirmed",
      event_type_id: "evt_1",
    },
  ]

  let slots = @bookings_server.compute_user_day_slots(
    monday,
    "Asia/Shanghai",
    30,
    0,
    15,
    2, // earliest = 10:00
    30,
    8,
    @bookings_server.default_weekly_hours(),
    None,
    existing,
    now_ms~,
  )
  let labels = slots.map(s => s.label)
  assert_false(labels.contains("09:30"))
  assert_false(labels.contains("10:00"))
  assert_false(labels.contains("10:30"))
  assert_true(labels.contains("11:00"))

  // Exception unavailable blocks all slots
  let exc_block : @bookings_server.AvailabilityException = {
    id: "e1",
    user_id: 1,
    date: monday,
    is_unavailable: true,
    slots: [],
    reason: "Holiday",
    created_at: "",
  }
  let blocked = @bookings_server.compute_user_day_slots(
    monday,
    "Asia/Shanghai",
    30,
    0,
    0,
    0,
    30,
    8,
    @bookings_server.default_weekly_hours(),
    Some(exc_block),
    [],
    now_ms~,
  )
  assert_eq(blocked.length(), 0)

  // Custom exception slots override weekly hours (e.g. Sunday override)
  let sunday = "2027-01-03"
  let exc_custom : @bookings_server.AvailabilityException = {
    id: "e2",
    user_id: 1,
    date: sunday,
    is_unavailable: false,
    slots: [{ start: "10:00", end: "11:00" }],
    reason: "Special Sunday session",
    created_at: "",
  }
  let sun_now = @bookings_server.zoned_local_to_utc_ms(
    sunday,
    "08:00",
    timezone="Asia/Shanghai",
  )
  let custom_slots = @bookings_server.compute_user_day_slots(
    sunday,
    "Asia/Shanghai",
    30,
    0,
    0,
    0,
    30,
    8,
    @bookings_server.default_weekly_hours(),
    Some(exc_custom),
    [],
    now_ms=sun_now,
  )
  assert_eq(custom_slots.map(s => s.label), ["10:00", "10:30"])

  // Daily limit = 1 caps day
  let capped = @bookings_server.compute_user_day_slots(
    monday,
    "Asia/Shanghai",
    30,
    0,
    0,
    0,
    30,
    1,
    @bookings_server.default_weekly_hours(),
    None,
    existing,
    now_ms~,
  )
  assert_eq(capped.length(), 0)
}

///|
async test "sqlite WAL, idempotent demo seeding, and skip_seed flag" {
  let tmp = @fs.tmpdir(prefix="bookings_seed_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })

  // 1. Seeded DB
  let db_path = "\{tmp}/seeded.db"
  let s1 = @bookings_server.Store::open(db_path)
  assert_eq(s1.journal_mode().to_lower(), "wal")
  let evs1 = s1.list_event_types_for_user(test_admin())
  assert_eq(evs1.length(), 3)
  let (bks1, _, _) = s1.list_bookings_for_user(test_admin(), tab="all")
  assert_eq(bks1.length(), 4)
  s1.close()

  // 2. Re-opening is strictly idempotent (no duplicate rows)
  let s2 = @bookings_server.Store::open(db_path)
  assert_eq(s2.list_event_types_for_user(test_admin()).length(), 3)
  let (bks2, _, _) = s2.list_bookings_for_user(test_admin(), tab="all")
  assert_eq(bks2.length(), 4)
  s2.close()

  // 3. skip_seed = true starts completely empty
  let s3 = @bookings_server.Store::open("\{tmp}/empty.db", skip_seed=true)
  assert_eq(s3.list_event_types_for_user(test_admin()).length(), 0)
  let (bks3, _, _) = s3.list_bookings_for_user(test_admin(), tab="all")
  assert_eq(bks3.length(), 0)
  s3.close()
}

///|
async test "round-robin assignment, exception routing, and transactional 409 SLOT_CONFLICT" {
  let tmp = @fs.tmpdir(prefix="bookings_rr_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })

  let store = @bookings_server.Store::open("\{tmp}/rr.db", skip_seed=true)
  defer store.close()

  // Pure round-robin pick prefers least loaded host
  let avail : Map[Int32, Bool] = Map([(1, true), (2, true)])
  let counts : Map[Int32, Int32] = Map([(1, 3), (2, 1)])
  let picked = @bookings_server.pick_round_robin_host(
    [
      { userid: 1, nickname: "A", email: "", avatar: "" },
      { userid: 2, nickname: "B", email: "", avatar: "" },
    ],
    avail,
    counts,
  )
  assert_eq(picked.unwrap().userid, 2)

  let _ = store.save_availability_for_user(
    1,
    "张明",
    "Asia/Shanghai",
    @bookings_server.default_weekly_hours(),
  )
  let _ = store.save_availability_for_user(
    2,
    "李华",
    "Asia/Shanghai",
    @bookings_server.default_weekly_hours(),
  )

  let ev_body : Map[String, Json] = Map([])
  ev_body["slug"] = Json::string("rr-demo")
  ev_body["title"] = Json::string("团队轮询演示")
  ev_body["durationMinutes"] = Json::number(30.0)
  ev_body["bufferBeforeMinutes"] = Json::number(0.0)
  ev_body["bufferAfterMinutes"] = Json::number(0.0)
  ev_body["dailyLimit"] = Json::number(8.0)
  ev_body["minNoticeHours"] = Json::number(0.0)
  ev_body["maxAdvanceDays"] = Json::number(60.0)
  ev_body["meetingType"] = Json::string("online")
  ev_body["meetingLocation"] = Json::string("https://meet.example.com/rr")
  ev_body["assignmentMode"] = Json::string("round_robin")
  ev_body["hostUsers"] = Json::array([
    @bookings_server.UserLite::{ userid: 1, nickname: "张明", email: "", avatar: "" }.to_json(),
    @bookings_server.UserLite::{ userid: 2, nickname: "李华", email: "", avatar: "" }.to_json(),
  ])
  let _ = store.create_event_type(ev_body, test_admin())

  let now_ms = @bookings_server.zoned_local_to_utc_ms(
    "2027-01-03",
    "09:00",
    timezone="Asia/Shanghai",
  )
  let slot_start = @plugin_kit.format_iso_ms(
    @bookings_server.zoned_local_to_utc_ms(
      "2027-01-04",
      "10:00",
      timezone="Asia/Shanghai",
    ),
  )

  let first = store.create_booking_transactional(
    "rr-demo",
    slot_start,
    "客户甲",
    "a@test.com",
    now_ms~,
  )
  assert_eq(first.host_user_id, 1)

  let second = store.create_booking_transactional(
    "rr-demo",
    slot_start,
    "客户乙",
    "b@test.com",
    now_ms~,
  )
  assert_eq(second.host_user_id, 2)

  // Third booking on same slot MUST fail with Conflict("SLOT_CONFLICT", ...)
  let mut got_conflict = false
  try {
    let _ = store.create_booking_transactional(
      "rr-demo",
      slot_start,
      "客户丙",
      "c@test.com",
      now_ms~,
    )
  } catch {
    @plugin_kit.Conflict(code, _) => {
      assert_eq(code, "SLOT_CONFLICT")
      got_conflict = true
    }
    _ => ()
  }
  assert_true(got_conflict)

  // Exception on Host 1 on 2027-01-05 auto-routes to Host 2
  let _ = store.upsert_exception_for_user(
    1,
    "2027-01-05",
    is_unavailable=true,
    reason="休假",
  )
  let day2_start = @plugin_kit.format_iso_ms(
    @bookings_server.zoned_local_to_utc_ms(
      "2027-01-05",
      "10:00",
      timezone="Asia/Shanghai",
    ),
  )
  let third = store.create_booking_transactional(
    "rr-demo",
    day2_start,
    "客户丁",
    "d@test.com",
    now_ms~,
  )
  assert_eq(third.host_user_id, 2)
}

///|
async test "HTTP security (401/403), public booking lifecycle, 409 conflict, .ics, one-time download 404, reminder scan & static SPA" {
  with_test_server((app, base_url, sent) => {
    // 1. Public health check
    let (h_resp, h_body) = @http.get("\{base_url}/api/health")
    assert_eq(h_resp.code, 200)
    let h_obj = parse_obj(h_body.text())
    assert_eq(@bookings_server.json_str(h_obj, "status", ""), "ok")
    assert_eq(@bookings_server.json_str(h_obj, "engine", ""), "moonbit-native")

    // 2. All internal /api/* without Bearer token MUST return HTTP 401
    let unauth_gets = [
      "/api/me",
      "/api/bookings",
      "/api/bookings/bk_demo_001",
      "/api/bookings/bk_demo_001/ics",
      "/api/event-types",
      "/api/availability",
    ]
    for path in unauth_gets {
      let (r, _) = @http.get("\{base_url}\{path}")
      assert_eq(r.code, 401)
    }
    let (r_exp_unauth, _) = @http.post(
      "\{base_url}/api/exports",
      "{}",
      headers=json_headers(),
    )
    assert_eq(r_exp_unauth.code, 401)
    let (r_bad_tok, _) = @http.get(
      "\{base_url}/api/me",
      headers=bearer_headers("invalid-token"),
    )
    assert_eq(r_bad_tok.code, 401)

    // 3. Host isolation: host B (userid=2) gets 403 on bk_demo_001 (host 1), 200 on bk_demo_002 (host 2)
    let (r_forb, _) = @http.get(
      "\{base_url}/api/bookings/bk_demo_001",
      headers=bearer_headers("host-b-token"),
    )
    assert_eq(r_forb.code, 403)
    let (r_own, _) = @http.get(
      "\{base_url}/api/bookings/bk_demo_002",
      headers=bearer_headers("host-b-token"),
    )
    assert_eq(r_own.code, 200)

    // 4. Internal /api/bookings/:id/ics works for authorized host
    let (r_ics_int, b_ics_int) = @http.get(
      "\{base_url}/api/bookings/bk_demo_002/ics",
      headers=bearer_headers("host-b-token"),
    )
    assert_eq(r_ics_int.code, 200)
    assert_true(b_ics_int.text().contains("BEGIN:VCALENDAR"))
    assert_true(b_ics_int.text().contains("BEGIN:VEVENT"))

    // 5. Create solo event type via internal API
    let create_ev_json =
      #|{"slug":"solo-consult","title":"1v1 顾问咨询","durationMinutes":30,"bufferBeforeMinutes":0,"bufferAfterMinutes":0,"minNoticeHours":0,"maxAdvanceDays":30,"meetingType":"online","meetingLocation":"https://meet.dootask.com/solo","assignmentMode":"individual"}
    let (r_cev, _) = @http.post(
      "\{base_url}/api/event-types",
      create_ev_json,
      headers=json_headers(token="admin-token"),
    )
    assert_eq(r_cev.code, 201)

    // 6. Public event type strips internal fields (no ownerId / createdBy)
    let (r_pev, b_pev) = @http.get(
      "\{base_url}/api/public/event-types/solo-consult",
    )
    assert_eq(r_pev.code, 200)
    let pev_obj = match parse_obj(b_pev.text()).get("eventType") {
      Some(Object(m)) => m
      _ => abort("missing eventType")
    }
    assert_eq(@bookings_server.json_str(pev_obj, "slug", ""), "solo-consult")
    assert_true(pev_obj.get("ownerId") is None)
    assert_true(pev_obj.get("createdBy") is None)

    // 7. Find next workday with >= 2 slots
    let today_iso = @bookings_server.get_zoned_parts(
      @plugin_kit.now_ms(),
      timezone="Asia/Shanghai",
    ).iso_date
    let mut slot0 = ""
    let mut slot1 = ""
    for offset in 1..<=7 {
      let d = @bookings_server.add_days_iso_date(today_iso, offset)
      let (r_sl, b_sl) = @http.get(
        "\{base_url}/api/public/event-types/solo-consult/slots?date=\{d}",
      )
      assert_eq(r_sl.code, 200)
      match parse_obj(b_sl.text()).get("slots") {
        Some(Array(arr)) if arr.length() >= 2 => {
          if arr[0] is Object(m0) && arr[1] is Object(m1) {
            slot0 = @bookings_server.json_str(m0, "startTime", "")
            slot1 = @bookings_server.json_str(m1, "startTime", "")
            break
          }
        }
        _ => ()
      }
    }
    assert_true(slot0 != "" && slot1 != "")

    // 8. Public booking creation (201) + duplicate slot returns 409 SLOT_CONFLICT
    let bk_payload : Map[String, Json] = Map([])
    bk_payload["slug"] = Json::string("solo-consult")
    bk_payload["startTime"] = Json::string(slot0)
    bk_payload["guestName"] = Json::string("王小川")
    bk_payload["guestContact"] = Json::string("wang@client.com")
    bk_payload["guestNotes"] = Json::string("讨论年度合作")
    let (r_bk, b_bk) = @http.post(
      "\{base_url}/api/public/bookings",
      Json::object(bk_payload).stringify(),
      headers=json_headers(),
    )
    assert_eq(r_bk.code, 201)
    let bk_obj = match parse_obj(b_bk.text()).get("booking") {
      Some(Object(m)) => m
      _ => abort("missing booking")
    }
    let manage_token = @bookings_server.json_str(bk_obj, "manageToken", "")
    let booking_code = @bookings_server.json_str(bk_obj, "bookingCode", "")
    assert_true(manage_token.has_prefix("mng_"))
    assert_true(booking_code.has_prefix("BK-"))
    assert_true(bk_obj.get("hostNotes") is None)
    assert_true(bk_obj.get("hostUserId") is None)

    let (r_dup, b_dup) = @http.post(
      "\{base_url}/api/public/bookings",
      Json::object(bk_payload).stringify(),
      headers=json_headers(),
    )
    assert_eq(r_dup.code, 409)
    assert_eq(
      @bookings_server.json_str(parse_obj(b_dup.text()), "code", ""),
      "SLOT_CONFLICT",
    )

    // 9. Public manage GET, .ics download, reschedule & cancel
    let (r_mget, b_mget) = @http.get(
      "\{base_url}/api/public/manage/\{manage_token}",
    )
    assert_eq(r_mget.code, 200)
    let mget_bk = match parse_obj(b_mget.text()).get("booking") {
      Some(Object(m)) => m
      _ => abort("missing manage booking")
    }
    assert_true(mget_bk.get("hostNotes") is None)
    assert_true(mget_bk.get("hostUserId") is None)

    let (r_pics, b_pics) = @http.get(
      "\{base_url}/api/public/manage/\{manage_token}/ics",
    )
    assert_eq(r_pics.code, 200)
    let pics_txt = b_pics.text()
    assert_true(pics_txt.contains("BEGIN:VCALENDAR"))
    assert_true(pics_txt.contains(booking_code))
    assert_true(pics_txt.contains("END:VCALENDAR"))

    // Reschedule via PATCH /api/public/manage/:token
    let resched_body : Map[String, Json] = Map([])
    resched_body["action"] = Json::string("reschedule")
    resched_body["startTime"] = Json::string(slot1)
    let (r_resched, b_resched) = @http.request(
      "\{base_url}/api/public/manage/\{manage_token}",
      @http.Patch,
      json_headers(),
      Json::object(resched_body).stringify(),
    )
    assert_eq(r_resched.code, 200)
    let resched_bk = match parse_obj(b_resched.text()).get("booking") {
      Some(Object(m)) => m
      _ => abort("missing resched booking")
    }
    assert_eq(@bookings_server.json_str(resched_bk, "startTime", ""), slot1)

    // Cancel via PATCH /api/public/manage/:token
    let cancel_body =
      #|{"action":"cancel","cancelReason":"临时出差调整"}
    let (r_cancel, b_cancel) = @http.request(
      "\{base_url}/api/public/manage/\{manage_token}",
      @http.Patch,
      json_headers(),
      cancel_body,
    )
    assert_eq(r_cancel.code, 200)
    let cancel_bk = match parse_obj(b_cancel.text()).get("booking") {
      Some(Object(m)) => m
      _ => abort("missing cancel booking")
    }
    assert_eq(@bookings_server.json_str(cancel_bk, "status", ""), "cancelled")
    assert_eq(
      @bookings_server.json_str(cancel_bk, "cancelReason", ""),
      "临时出差调整",
    )

    // 10. One-time short link via POST /api/exports: 1st GET -> 200, 2nd GET -> 404
    let sample_xlsx_bytes = @utf8.encode("PK\u{0003}\u{0004}mock-xlsx-payload")
    let exp_req : Map[String, Json] = Map([])
    exp_req["filename"] = Json::string("bookings-2026-12-25.xlsx")
    exp_req["contentBase64"] = Json::string(
      @plugin_kit.base64_encode(sample_xlsx_bytes),
    )
    let (r_exp, b_exp) = @http.post(
      "\{base_url}/api/exports",
      Json::object(exp_req).stringify(),
      headers=json_headers(token="admin-token"),
    )
    assert_eq(r_exp.code, 200)
    let exp_obj = parse_obj(b_exp.text())
    let dl_token = @bookings_server.json_str(exp_obj, "token", "")
    assert_true(dl_token != "")
    assert_true(
      @bookings_server.json_str(exp_obj, "url", "").has_prefix(
        "/apps/bookings/api/downloads/",
      ),
    )

    let (r_dl1, b_dl1) = @http.get("\{base_url}/api/downloads/\{dl_token}")
    assert_eq(r_dl1.code, 200)
    assert_eq(b_dl1.binary(), sample_xlsx_bytes)

    // Second request to one-time link MUST return 404
    let (r_dl2, _) = @http.get("\{base_url}/api/downloads/\{dl_token}")
    assert_eq(r_dl2.code, 404)

    // 11. CSV compatibility via POST /api/bookings/export?format=csv
    let (r_csv_exp, b_csv_exp) = @http.post(
      "\{base_url}/api/bookings/export?format=csv",
      "{\"tab\":\"all\",\"scope\":\"all\",\"format\":\"csv\"}",
      headers=json_headers(token="admin-token"),
    )
    assert_eq(r_csv_exp.code, 200)
    let csv_url = @bookings_server.json_str(parse_obj(b_csv_exp.text()), "url", "")
    let csv_tok = csv_url.split("/").collect().last().unwrap().to_owned()
    let (r_csv_dl, b_csv_dl) = @http.get("\{base_url}/api/downloads/\{csv_tok}")
    assert_eq(r_csv_dl.code, 200)
    assert_true(b_csv_dl.text().contains("预约编号"))
    assert_true(b_csv_dl.text().contains("30分钟产品演示"))
    let (r_csv_dl2, _) = @http.get("\{base_url}/api/downloads/\{csv_tok}")
    assert_eq(r_csv_dl2.code, 404)

    // 12. 15-minute pre-meeting reminder scan triggers once with .open-micro-app link
    let bk_demo_1 = app.store.get_booking_by_id("bk_demo_001").unwrap()
    let start_ms = @plugin_kit.parse_iso_to_ms(bk_demo_1.start_time).unwrap()
    let ten_min_before = start_ms - 10L * 60_000L
    let prev_sent_len = sent.length()
    let (scanned1, notified1) = app.run_reminder_scan(now_ms=ten_min_before)
    assert_eq(scanned1, 1)
    assert_eq(notified1, 1)
    assert_eq(sent.length(), prev_sent_len + 1)
    let (rem_uid, rem_text) = sent[sent.length() - 1]
    assert_eq(rem_uid, bk_demo_1.host_user_id)
    assert_true(rem_text.contains("会前 15 分钟提醒"))
    assert_true(rem_text.contains("class=\"open-micro-app\""))
    assert_true(rem_text.contains("\"bookingId\":\"bk_demo_001\""))

    // Second scan at same time must NOT duplicate
    let (scanned2, notified2) = app.run_reminder_scan(now_ms=ten_min_before)
    assert_eq(scanned2, 0)
    assert_eq(notified2, 0)

    // 13. Static SPA fallback, missing /assets/* -> 404, path traversal -> 400
    let (r_spa, b_spa) = @http.get("\{base_url}/b/product-demo-30m")
    assert_eq(r_spa.code, 200)
    assert_true(b_spa.text().contains("Bookings SPA"))

    let (r_asset_ok, _) = @http.get("\{base_url}/assets/app.js")
    assert_eq(r_asset_ok.code, 200)

    let (r_asset_miss, _) = @http.get("\{base_url}/assets/does-not-exist.js")
    assert_eq(r_asset_miss.code, 404)

    let (r_trav, _) = @http.get("\{base_url}/assets/%2e%2e/secret.txt")
    assert_eq(r_trav.code, 400)
  })
}

///|
async test "internal CRUD: event-types update/delete, availability save/exceptions, booking notes/complete, and prefixed /apps/bookings/api paths" {
  with_test_server((_, base_url, _) => {
    // 1. Prefixed /apps/bookings/api/me works identically (for direct OpenAPI / doo app call compatibility)
    let (r_me, b_me) = @http.get(
      "\{base_url}/apps/bookings/api/me",
      headers=bearer_headers("admin-token"),
    )
    assert_eq(r_me.code, 200)
    let me_obj = parse_obj(b_me.text())
    assert_eq(@bookings_server.json_str(me_obj, "defaultTimezone", ""), "Asia/Shanghai")

    // 2. PATCH /api/bookings/:id -> notes & complete
    let (r_notes, b_notes) = @http.request(
      "\{base_url}/api/bookings/bk_demo_001",
      @http.Patch,
      json_headers(token="admin-token"),
      "{\"action\":\"notes\",\"hostNotes\":\"重要VIP客户\"}",
    )
    assert_eq(r_notes.code, 200)
    let nb = match parse_obj(b_notes.text()).get("booking") {
      Some(Object(m)) => m
      _ => abort("missing booking")
    }
    assert_eq(@bookings_server.json_str(nb, "hostNotes", ""), "重要VIP客户")

    let (r_comp, b_comp) = @http.request(
      "\{base_url}/api/bookings/bk_demo_001",
      @http.Patch,
      json_headers(token="admin-token"),
      "{\"action\":\"complete\"}",
    )
    assert_eq(r_comp.code, 200)
    let cb = match parse_obj(b_comp.text()).get("booking") {
      Some(Object(m)) => m
      _ => abort("missing booking")
    }
    assert_eq(@bookings_server.json_str(cb, "status", ""), "completed")

    // 3. PUT /api/availability & POST/DELETE /api/availability/exceptions
    let avail_body =
      #|{"timezone":"Asia/Tokyo","weeklyHours":{"0":[],"1":[{"start":"10:00","end":"16:00"}],"2":[],"3":[],"4":[],"5":[],"6":[]}}
    let (r_av, b_av) = @http.request(
      "\{base_url}/api/availability",
      @http.Put,
      json_headers(token="admin-token"),
      avail_body,
    )
    assert_eq(r_av.code, 200)
    let sched = match parse_obj(b_av.text()).get("schedule") {
      Some(Object(m)) => m
      _ => abort("missing schedule")
    }
    assert_eq(@bookings_server.json_str(sched, "timezone", ""), "Asia/Tokyo")

    let (r_exc, b_exc) = @http.post(
      "\{base_url}/api/availability/exceptions",
      "{\"date\":\"2027-05-01\",\"isUnavailable\":true,\"reason\":\"劳动节休假\"}",
      headers=json_headers(token="admin-token"),
    )
    assert_eq(r_exc.code, 201)
    let exc_id = match parse_obj(b_exc.text()).get("exception") {
      Some(Object(m)) => @bookings_server.json_str(m, "id", "")
      _ => abort("missing exception")
    }
    assert_true(exc_id.has_prefix("exc_"))

    let (r_dexc, _) = @http.request(
      "\{base_url}/api/availability/exceptions/\{exc_id}",
      @http.Delete,
      bearer_headers("admin-token"),
      "",
    )
    assert_eq(r_dexc.code, 200)

    // 4. Create, PATCH, and DELETE event-type
    let (r_ce, b_ce) = @http.post(
      "\{base_url}/api/event-types",
      "{\"slug\":\"temp-meeting\",\"title\":\"临时沟通\",\"durationMinutes\":15,\"meetingType\":\"phone\",\"assignmentMode\":\"individual\"}",
      headers=json_headers(token="admin-token"),
    )
    assert_eq(r_ce.code, 201)
    let ev_id = match parse_obj(b_ce.text()).get("eventType") {
      Some(Object(m)) => @bookings_server.json_str(m, "id", "")
      _ => abort("missing eventType")
    }

    let (r_ue, b_ue) = @http.request(
      "\{base_url}/api/event-types/\{ev_id}",
      @http.Patch,
      json_headers(token="admin-token"),
      "{\"title\":\"临时电话沟通\",\"isActive\":false}",
    )
    assert_eq(r_ue.code, 200)
    let uev = match parse_obj(b_ue.text()).get("eventType") {
      Some(Object(m)) => m
      _ => abort("missing eventType")
    }
    assert_eq(@bookings_server.json_str(uev, "title", ""), "临时电话沟通")
    assert_eq(@bookings_server.json_bool(uev, "isActive", true), false)

    let (r_de, _) = @http.request(
      "\{base_url}/api/event-types/\{ev_id}",
      @http.Delete,
      bearer_headers("admin-token"),
      "",
    )
    assert_eq(r_de.code, 200)
  })
}

///|
async test "router serves pre-compressed .br and .gz static assets with Vary header" {
  let tmp = @fs.tmpdir(prefix="bookings_br_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })
  let sdir = "\{tmp}/public"
  @fs.mkdir("\{sdir}/assets", permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file("\{sdir}/index.html", "<!doctype html><html><body>SPA</body></html>")
  @fs.write_file("\{sdir}/index.html.br", "INDEX_BR")
  @fs.write_file("\{sdir}/assets/main.js", "console.log('raw');")
  @fs.write_file("\{sdir}/assets/main.js.br", "MAIN_BR")
  @fs.write_file("\{sdir}/assets/main.js.gz", "MAIN_GZ")

  with_test_server(skip_seed=true, static_dir=sdir, (_app, base_url, _sent) => {
    let h_br : Map[@http.CaseInsensitiveString, String] = Map([])
    h_br[@http.CaseInsensitiveString("Accept-Encoding")] = "gzip, deflate, br"
    let (r_br, b_br) = @http.get("\{base_url}/apps/bookings/assets/main.js", headers=h_br)
    assert_eq(r_br.code, 200)
    assert_eq(b_br.text(), "MAIN_BR")
    assert_eq(
      r_br.headers.get(@http.CaseInsensitiveString("Content-Encoding")),
      Some("br"),
    )
    assert_eq(
      r_br.headers.get(@http.CaseInsensitiveString("Vary")),
      Some("Accept-Encoding"),
    )
    assert_eq(
      r_br.headers.get(@http.CaseInsensitiveString("Content-Type")),
      Some("application/javascript; charset=utf-8"),
    )

    let h_gz : Map[@http.CaseInsensitiveString, String] = Map([])
    h_gz[@http.CaseInsensitiveString("Accept-Encoding")] = "gzip"
    let (r_gz, b_gz) = @http.get("\{base_url}/assets/main.js", headers=h_gz)
    assert_eq(r_gz.code, 200)
    assert_eq(b_gz.text(), "MAIN_GZ")
    assert_eq(
      r_gz.headers.get(@http.CaseInsensitiveString("Content-Encoding")),
      Some("gzip"),
    )

    let (r_idx, b_idx) = @http.get("\{base_url}/apps/bookings/", headers=h_br)
    assert_eq(r_idx.code, 200)
    assert_eq(b_idx.text(), "INDEX_BR")
    assert_eq(
      r_idx.headers.get(@http.CaseInsensitiveString("Content-Encoding")),
      Some("br"),
    )
    assert_eq(
      r_idx.headers.get(@http.CaseInsensitiveString("Vary")),
      Some("Accept-Encoding"),
    )
  })
}
