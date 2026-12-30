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
async fn http_delete(
  base : String,
  path : String,
  headers : Map[@http.CaseInsensitiveString, String],
) -> Int32 {
  let client = @http.Client(base)
  defer client.close()
  client.request(@http.Delete, path, extra_headers=headers)
  let resp = client.end_request()
  let _ = client.read_all()
  resp.code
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
fn alice_user() -> @polls_server.AuthUser {
  {
    userid: 101,
    nickname: "林清风",
    email: "alice@example.com",
    avatar: "/uploads/alice.png",
    is_admin: true,
    token: "dta_alice",
  }
}

///|
fn bob_user() -> @polls_server.AuthUser {
  {
    userid: 202,
    nickname: "张思远",
    email: "bob@example.com",
    avatar: "/uploads/bob.png",
    is_admin: false,
    token: "dta_bob",
  }
}

///|
fn carol_user() -> @polls_server.AuthUser {
  {
    userid: 303,
    nickname: "陈沐瑶",
    email: "carol@example.com",
    avatar: "/uploads/carol.png",
    is_admin: false,
    token: "dta_carol",
  }
}

///|
async fn with_test_server(
  skip_seed~ : Bool = true,
  run : async (
    @polls_server.AppState,
    String,
    Array[(Int32, String)],
    Array[(Int32, String)],
  ) -> Unit,
) -> Unit {
  let tmp = @fs.tmpdir(prefix="polls_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })

  let sdir = "\{tmp}/public"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir("\{sdir}/assets", permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file(
    "\{sdir}/index.html",
    "<!doctype html><html><body>Polls SPA</body></html>",
  )
  @fs.write_file("\{sdir}/assets/app.js", "console.log('polls');")
  @fs.write_file("\{sdir}/assets/app.js.br", "PRECOMPRESSED_BR")
  @fs.write_file("\{sdir}/assets/app.js.gz", "PRECOMPRESSED_GZ")

  let config : @polls_server.AppConfig = {
    db_path: "\{tmp}/polls.db",
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "polls",
    app_secret: "",
    version: "0.1.0",
    admin_user_ids: [101],
    skip_seed,
    dev_bypass_auth: false,
  }
  let app = @polls_server.AppState::init(config)
  defer app.close()

  let pushed_groups : Array[(Int32, String)] = []
  let reminded_users : Array[(Int32, String)] = []

  app.set_auth_hook(
    Some(tok => if tok == "dta_alice" {
      Some(alice_user())
    } else if tok == "dta_bob" {
      Some(bob_user())
    } else if tok == "dta_carol" {
      Some(carol_user())
    } else {
      None
    }),
  )
  app.set_group_push_hook(
    Some((did, md) => {
      pushed_groups.push((did, md))
      (true, "")
    }),
  )
  app.set_remind_hook(
    Some((uid, md) => {
      reminded_users.push((uid, md))
      true
    }),
  )
  app.set_dept_hook(
    Some(uid => if uid == 101 || uid == 202 {
      "产品研发部"
    } else if uid == 303 {
      "财务合规部"
    } else {
      "未分配部门"
    }),
  )

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  let port = srv.addr.port()
  let base = "http://127.0.0.1:\{port}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))
    run(app, base, pushed_groups, reminded_users)
  })
}

///|
async test "health, auth 401, precompressed static SPA, and seed polls" {
  with_test_server(skip_seed=false, (_app, base, _pushed, _reminded) => {
    let (h_res, h_body) = @http.get("\{base}/api/health")
    assert_eq(h_res.code, 200)
    let h_obj = parse_obj(h_body.text())
    assert_eq(h_obj.get("ok"), Some(Json::boolean(true)))
    assert_eq(h_obj.get("service"), Some(Json::string("polls")))
    assert_eq(h_obj.get("journalMode"), Some(Json::string("wal")))

    let (u_res, _) = @http.get("\{base}/api/polls")
    assert_eq(u_res.code, 401)

    let br_hdr : Map[@http.CaseInsensitiveString, String] = Map([])
    br_hdr[@http.CaseInsensitiveString("Accept-Encoding")] = "gzip, br"
    let (s_res, s_body) = @http.get("\{base}/assets/app.js", headers=br_hdr)
    assert_eq(s_res.code, 200)
    assert_eq(
      s_res.headers.get(@http.CaseInsensitiveString("content-encoding")),
      Some("br"),
    )
    assert_eq(s_body.text(), "PRECOMPRESSED_BR")

    let (f_res, f_body) = @http.get("\{base}/p/demo-schedule-meet")
    assert_eq(f_res.code, 200)
    assert_true(f_body.text().contains("Polls SPA"))

    let (l_res, l_body) = @http.get(
      "\{base}/api/polls",
      headers=bearer_headers("dta_bob"),
    )
    assert_eq(l_res.code, 200)
    let items = match parse_obj(l_body.text()).get("items") {
      Some(Array(a)) => a
      _ => abort("expected items array")
    }
    assert_eq(items.length(), 3)
  })
}

///|
async test "schedule matrix voting, confirmation, RFC 5545 .ics export & result announcement" {
  with_test_server(skip_seed=true, (_app, base, pushed, _reminded) => {
    let create_payload =
      #|{
      #|  "title": "版本发布评审约时",
      #|  "description": "请标记各时间段是否有空",
      #|  "pollType": "schedule",
      #|  "anonymous": false,
      #|  "resultVisibility": "always",
      #|  "publicEnabled": true,
      #|  "options": [
      #|    {"slotDate": "2027-01-10", "startTime": "10:00", "endTime": "11:00", "description": "3F 灵感会议室"},
      #|    {"slotDate": "2027-01-10", "startTime": "15:00", "endTime": "16:00"},
      #|    {"slotDate": "2027-01-11", "startTime": "10:00", "endTime": "11:00"}
      #|  ]
      #|}
    let (c_res, c_body) = @http.post(
      "\{base}/api/polls",
      create_payload,
      headers=json_headers(token="dta_alice"),
    )
    assert_eq(c_res.code, 201)
    let poll = match parse_obj(c_body.text()).get("poll") {
      Some(Object(m)) => m
      _ => abort("missing poll")
    }
    let poll_id = match poll.get("id") { Some(String(s)) => s; _ => "" }
    let share_token = match poll.get("shareToken") { Some(String(s)) => s; _ => "" }
    let opts = match poll.get("options") { Some(Array(a)) => a; _ => [] }
    let opt0 = match opts[0] { Object(m) => match m.get("id") { Some(String(s)) => s; _ => "" }; _ => "" }
    let opt1 = match opts[1] { Object(m) => match m.get("id") { Some(String(s)) => s; _ => "" }; _ => "" }
    let opt2 = match opts[2] { Object(m) => match m.get("id") { Some(String(s)) => s; _ => "" }; _ => "" }

    // Before confirming slot, .ics export returns 400
    let (ics_err, _) = @http.get(
      "\{base}/api/polls/\{poll_id}/calendar.ics",
      headers=bearer_headers("dta_alice"),
    )
    assert_eq(ics_err.code, 400)

    // Votes
    let v1 = "{\"scheduleChoices\":{\"" + opt0 + "\":\"available\",\"" + opt1 + "\":\"maybe\",\"" + opt2 + "\":\"unavailable\"}}"
    let (v1_res, _) = @http.post(
      "\{base}/api/polls/\{poll_id}/vote",
      v1,
      headers=json_headers(token="dta_alice"),
    )
    assert_eq(v1_res.code, 200)

    let v2 = "{\"scheduleChoices\":{\"" + opt0 + "\":\"available\",\"" + opt1 + "\":\"available\",\"" + opt2 + "\":\"available\"}}"
    let (v2_res, v2_body) = @http.post(
      "\{base}/api/polls/\{poll_id}/vote",
      v2,
      headers=json_headers(token="dta_bob"),
    )
    assert_eq(v2_res.code, 200)
    let stats = match parse_obj(v2_body.text()).get("poll") {
      Some(Object(p)) => match p.get("stats") { Some(Object(s)) => s; _ => abort("missing stats") }
      _ => abort("missing poll")
    }
    let rec = match stats.get("recommendedOptionIds") { Some(Array(a)) => a; _ => [] }
    assert_eq(rec.length(), 1)
    assert_eq(rec[0], Json::string(opt0))

    // Non-creator Bob cannot confirm slot -> 403
    let (f_res, _) = @http.post(
      "\{base}/api/polls/\{poll_id}/confirm-slot",
      "{\"optionId\":\"" + opt0 + "\"}",
      headers=json_headers(token="dta_bob"),
    )
    assert_eq(f_res.code, 403)

    // Creator Alice locks final slot -> 200
    let (cf_res, _) = @http.post(
      "\{base}/api/polls/\{poll_id}/confirm-slot",
      "{\"optionId\":\"" + opt0 + "\"}",
      headers=json_headers(token="dta_alice"),
    )
    assert_eq(cf_res.code, 200)

    // RFC 5545 .ics export succeeds (authenticated & public)
    let (ics_res, ics_body) = @http.get(
      "\{base}/api/polls/\{poll_id}/calendar.ics",
      headers=bearer_headers("dta_alice"),
    )
    assert_eq(ics_res.code, 200)
    let ics_text = ics_body.text()
    assert_true(ics_text.contains("BEGIN:VCALENDAR\r\n"))
    assert_true(ics_text.contains("BEGIN:VEVENT\r\n"))
    // 2027-01-10 10:00 +08:00 -> 20270110T020000Z
    assert_true(ics_text.contains("DTSTART:20270110T020000Z\r\n"))
    assert_true(ics_text.contains("DTEND:20270110T030000Z\r\n"))
    assert_true(ics_text.contains("SUMMARY:版本发布评审约时\r\n"))
    assert_true(ics_text.contains("LOCATION:3F 灵感会议室\r\n"))

    let (pub_ics_res, pub_ics_body) = @http.get(
      "\{base}/api/public/polls/\{share_token}/calendar.ics",
    )
    assert_eq(pub_ics_res.code, 200)
    assert_true(pub_ics_body.text().contains("END:VCALENDAR"))

    // One-click announce final result to group chat
    let (ann_res, _) = @http.post(
      "\{base}/api/polls/\{poll_id}/push-groups",
      "{\"dialogIds\":[601],\"kind\":\"result\",\"note\":\"请准时参会\"}",
      headers=json_headers(token="dta_alice"),
    )
    assert_eq(ann_res.code, 200)
    assert_eq(pushed.length(), 1)
    assert_true(pushed[0].1.contains("投票结果公布"))
    assert_true(pushed[0].1.contains("最终定档时间"))
    assert_true(pushed[0].1.contains("2027-01-10 10:00-11:00"))
  })
}

///|
async test "templates CRUD and one-click reuse with smart next-cycle date shifting" {
  with_test_server(skip_seed=true, (_app, base, _pushed, _reminded) => {
    // 5 built-in templates returned by default
    let (t_res, t_body) = @http.get(
      "\{base}/api/templates",
      headers=bearer_headers("dta_bob"),
    )
    assert_eq(t_res.code, 200)
    let builtins = match parse_obj(t_body.text()).get("items") {
      Some(Array(a)) => a
      _ => abort("missing items")
    }
    assert_eq(builtins.length(), 5)

    // Cannot delete built-in template -> 403
    let del_bi_code = http_delete(
      base,
      "/api/templates/tpl_builtin_weekly_schedule",
      bearer_headers("dta_alice"),
    )
    assert_eq(del_bi_code, 403)

    // Create a schedule poll with PAST slot dates & PAST deadline
    let old_poll_payload =
      #|{
      #|  "title": "每周例会约时",
      #|  "pollType": "schedule",
      #|  "deadlineAt": "2024-06-01T10:00:00.000Z",
      #|  "options": [
      #|    {"slotDate": "2024-06-03", "startTime": "10:00", "endTime": "11:00"},
      #|    {"slotDate": "2024-06-05", "startTime": "15:00", "endTime": "16:00"}
      #|  ]
      #|}
    let (c_res, c_body) = @http.post(
      "\{base}/api/polls",
      old_poll_payload,
      headers=json_headers(token="dta_alice"),
    )
    assert_eq(c_res.code, 201)
    let old_id = match parse_obj(c_body.text()).get("poll") {
      Some(Object(m)) => match m.get("id") { Some(String(s)) => s; _ => "" }
      _ => ""
    }

    // Save poll as custom template
    let (st_res, st_body) = @http.post(
      "\{base}/api/templates",
      "{\"sourcePollId\":\"" + old_id + "\",\"name\":\"自定义例会模板\"}",
      headers=json_headers(token="dta_alice"),
    )
    assert_eq(st_res.code, 201)
    let custom_tpl_id = match parse_obj(st_body.text()).get("template") {
      Some(Object(m)) => match m.get("id") { Some(String(s)) => s; _ => "" }
      _ => ""
    }
    assert_true(custom_tpl_id.has_prefix("tpl_"))

    // Verify GET /api/templates now has 6 items
    let (_, t2_body) = @http.get(
      "\{base}/api/templates",
      headers=bearer_headers("dta_bob"),
    )
    let all_tpls = match parse_obj(t2_body.text()).get("items") {
      Some(Array(a)) => a
      _ => []
    }
    assert_eq(all_tpls.length(), 6)

    // Delete custom template
    let dt_code = http_delete(
      base,
      "/api/templates/\{custom_tpl_id}",
      bearer_headers("dta_alice"),
    )
    assert_eq(dt_code, 200)

    // One-click reuse -> past slot dates & deadline MUST shift strictly into the future!
    let (r_res, r_body) = @http.post(
      "\{base}/api/polls/\{old_id}/reuse",
      "{}",
      headers=json_headers(token="dta_alice"),
    )
    assert_eq(r_res.code, 201)
    let reused = match parse_obj(r_body.text()).get("poll") {
      Some(Object(m)) => m
      _ => abort("missing reused poll")
    }
    assert_eq(reused.get("status"), Some(Json::string("open")))
    assert_eq(reused.get("isExpired"), Some(Json::boolean(false)))
    let r_opts = match reused.get("options") { Some(Array(a)) => a; _ => [] }
    let d0 = match r_opts[0] { Object(m) => match m.get("slotDate") { Some(String(s)) => s; _ => "" }; _ => "" }
    let d1 = match r_opts[1] { Object(m) => match m.get("slotDate") { Some(String(s)) => s; _ => "" }; _ => "" }
    let now_ms = @plugin_kit.now_ms()
    let ms0 = @polls_server.parse_ymd_to_ms(d0).unwrap()
    let ms1 = @polls_server.parse_ymd_to_ms(d1).unwrap()
    // Earliest slot shifted strictly into future, relative 2-day spacing preserved!
    assert_true(ms0 > now_ms)
    assert_eq(ms1 - ms0, 2L * 86_400_000L)
  })
}

///|
async test "target participants, non-voter reminder, department cross-tab with anonymous protection & UTF-8 BOM CSV" {
  with_test_server(skip_seed=true, (_app, base, _pushed, reminded) => {
    // Anonymous poll with target users [101, 202, 303]
    // Dept hook: 101 & 202 -> 产品研发部 (2 voters >= 2, shown), 303 -> 财务合规部 (1 voter < 2, suppressed!)
    let create_payload =
      #|{
      #|  "title": "匿名部门交叉统计测试",
      #|  "pollType": "single",
      #|  "anonymous": true,
      #|  "resultVisibility": "always",
      #|  "targetUserIds": [101, 202, 303],
      #|  "options": [
      #|    {"label": "=SUM(A1:A2) 方案一"},
      #|    {"label": "方案二"}
      #|  ]
      #|}
    let (c_res, c_body) = @http.post(
      "\{base}/api/polls",
      create_payload,
      headers=json_headers(token="dta_alice"),
    )
    assert_eq(c_res.code, 201)
    let poll = match parse_obj(c_body.text()).get("poll") {
      Some(Object(m)) => m
      _ => abort("missing poll")
    }
    let poll_id = match poll.get("id") { Some(String(s)) => s; _ => "" }
    let opts = match poll.get("options") { Some(Array(a)) => a; _ => [] }
    let o0 = match opts[0] { Object(m) => match m.get("id") { Some(String(s)) => s; _ => "" }; _ => "" }
    let o1 = match opts[1] { Object(m) => match m.get("id") { Some(String(s)) => s; _ => "" }; _ => "" }

    // Alice (101) & Bob (202) vote; Carol (303) has not voted yet
    let (v1, _) = @http.post(
      "\{base}/api/polls/\{poll_id}/vote",
      "{\"selectedOptionIds\":[\"" + o0 + "\"]}",
      headers=json_headers(token="dta_alice"),
    )
    assert_eq(v1.code, 200)
    let (v2, _) = @http.post(
      "\{base}/api/polls/\{poll_id}/vote",
      "{\"selectedOptionIds\":[\"" + o1 + "\"]}",
      headers=json_headers(token="dta_bob"),
    )
    assert_eq(v2.code, 200)

    // Remind non-voters -> ONLY Carol (303) should be reminded!
    let (rm_res, rm_body) = @http.post(
      "\{base}/api/polls/\{poll_id}/remind",
      "{\"note\":\"请下班前完成\"}",
      headers=json_headers(token="dta_alice"),
    )
    assert_eq(rm_res.code, 200)
    assert_eq(parse_obj(rm_body.text()).get("sent"), Some(Json::number(1.0)))
    assert_eq(reminded.length(), 1)
    assert_eq(reminded[0].0, 303)

    // Now Carol (303, 财务合规部 - single person dept!) votes
    let (v3, _) = @http.post(
      "\{base}/api/polls/\{poll_id}/vote",
      "{\"selectedOptionIds\":[\"" + o0 + "\"]}",
      headers=json_headers(token="dta_carol"),
    )
    assert_eq(v3.code, 200)

    // Creator/admin Alice fetches detail -> MUST NEVER see Bob/Carol identities or Carol's single-person dept!
    let (g_res, g_body) = @http.get(
      "\{base}/api/polls/\{poll_id}",
      headers=bearer_headers("dta_alice"),
    )
    assert_eq(g_res.code, 200)
    let detail_raw = g_body.text()
    assert_true(!detail_raw.contains("张思远"))
    assert_true(!detail_raw.contains("陈沐瑶"))
    assert_true(!detail_raw.contains("财务合规部"))

    let stats = match parse_obj(detail_raw).get("poll") {
      Some(Object(p)) => match p.get("stats") { Some(Object(s)) => s; _ => abort("no stats") }
      _ => abort("no poll")
    }
    let breakdown = match stats.get("departmentBreakdown") {
      Some(Array(a)) => a
      _ => abort("no departmentBreakdown")
    }
    // Bucket 1: 产品研发部 (2 voters, not suppressed); Bucket 2: 其他部门（样本保护） (1 voter, suppressed=true!)
    assert_eq(breakdown.length(), 2)
    let b0 = match breakdown[0] { Object(m) => m; _ => abort("no b0") }
    let b1 = match breakdown[1] { Object(m) => m; _ => abort("no b1") }
    assert_eq(b0.get("department"), Some(Json::string("产品研发部")))
    assert_eq(b0.get("suppressed"), Some(Json::boolean(false)))
    assert_eq(b1.get("suppressed"), Some(Json::boolean(true)))

    // Direct CSV export check: UTF-8 BOM + formula neutralization + strict anonymization
    let (csv_res, csv_body) = @http.get(
      "\{base}/api/polls/\{poll_id}/export.csv",
      headers=bearer_headers("dta_alice"),
    )
    assert_eq(csv_res.code, 200)
    let csv_bytes = csv_body.binary()
    assert_true(csv_bytes.length() > 3)
    assert_eq(csv_bytes[0], b'\xEF')
    assert_eq(csv_bytes[1], b'\xBB')
    assert_eq(csv_bytes[2], b'\xBF')
    let csv_text = csv_body.text()
    assert_true(csv_text.contains("'=SUM(A1:A2) 方案一"))
    assert_true(!csv_text.contains("张思远"))
    assert_true(csv_text.contains("受匿名样本保护"))

    // Export short link download works once
    let (el_res, el_body) = @http.post(
      "\{base}/api/polls/\{poll_id}/export-link",
      "{}",
      headers=json_headers(token="dta_alice"),
    )
    assert_eq(el_res.code, 200)
    let dl_url = match parse_obj(el_body.text()).get("url") {
      Some(String(s)) => s
      _ => ""
    }
    assert_true(dl_url.has_prefix("/apps/polls/api/downloads/"))
    let (dl_res, _) = @http.get("\{base}\{dl_url}")
    assert_eq(dl_res.code, 200)
  })
}

///|
async test "participant add-option with deduplication and allowChangeVote toggle" {
  with_test_server(skip_seed=true, (_app, base, _pushed, _reminded) => {
    let create_payload =
      #|{
      #|  "title": "聚餐餐厅征集",
      #|  "pollType": "multiple",
      #|  "minChoices": 1,
      #|  "maxChoices": 3,
      #|  "allowAddOption": true,
      #|  "allowChangeVote": true,
      #|  "options": [
      #|    {"label": "潮汕牛肉火锅"},
      #|    {"label": "川湘小馆"}
      #|  ]
      #|}
    let (c_res, c_body) = @http.post(
      "\{base}/api/polls",
      create_payload,
      headers=json_headers(token="dta_alice"),
    )
    assert_eq(c_res.code, 201)
    let poll_id = match parse_obj(c_body.text()).get("poll") {
      Some(Object(m)) => match m.get("id") { Some(String(s)) => s; _ => "" }
      _ => ""
    }

    // Participant Bob adds a new option -> 201 with addedByName recorded
    let (add_res, add_body) = @http.post(
      "\{base}/api/polls/\{poll_id}/options",
      "{\"label\":\"炭火烤肉\",\"description\":\"靠近地铁口\"}",
      headers=json_headers(token="dta_bob"),
    )
    assert_eq(add_res.code, 201)
    let added_opt = match parse_obj(add_body.text()).get("option") {
      Some(Object(m)) => m
      _ => abort("missing option")
    }
    assert_eq(added_opt.get("addedByName"), Some(Json::string("张思远")))
    let new_opt_id = match added_opt.get("id") { Some(String(s)) => s; _ => "" }

    // Duplicate option rejected with 409
    let (dup_res, _) = @http.post(
      "\{base}/api/polls/\{poll_id}/options",
      "{\"label\":\" 炭火烤肉 \"}",
      headers=json_headers(token="dta_carol"),
    )
    assert_eq(dup_res.code, 409)

    // Bob votes for the newly added option, then changes vote (allowChangeVote=true -> 200)
    let (v1, _) = @http.post(
      "\{base}/api/polls/\{poll_id}/vote",
      "{\"selectedOptionIds\":[\"" + new_opt_id + "\"]}",
      headers=json_headers(token="dta_bob"),
    )
    assert_eq(v1.code, 200)

    // Turn off allowChangeVote & allowAddOption via PUT
    let (u_res, _) = @http.put(
      "\{base}/api/polls/\{poll_id}",
      "{\"allowChangeVote\":false,\"allowAddOption\":false}",
      headers=json_headers(token="dta_alice"),
    )
    assert_eq(u_res.code, 200)

    // Now Bob cannot change vote -> 409, and Carol cannot add option -> 403
    let (v2, _) = @http.post(
      "\{base}/api/polls/\{poll_id}/vote",
      "{\"selectedOptionIds\":[\"" + new_opt_id + "\"]}",
      headers=json_headers(token="dta_bob"),
    )
    assert_eq(v2.code, 409)

    let (add_blocked, _) = @http.post(
      "\{base}/api/polls/\{poll_id}/options",
      "{\"label\":\"日料放题\"}",
      headers=json_headers(token="dta_carol"),
    )
    assert_eq(add_blocked.code, 403)
  })
}

///|
async test "smooth incremental migration preserves existing v1 SQLite database rows" {
  let tmp = @fs.tmpdir(prefix="polls_mig_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })
  let db_path = "\{tmp}/legacy.db"

  // Create a legacy v1 database WITHOUT new columns or poll_templates table
  let conn = @sqlite3.Connection::open(db_path) catch {
    e => abort("open legacy db failed: \{@debug.to_string(e)}")
  }
  let legacy_sql =
    #|CREATE TABLE polls (
    #|  id TEXT PRIMARY KEY,
    #|  title TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  poll_type TEXT NOT NULL DEFAULT 'single',
    #|  status TEXT NOT NULL DEFAULT 'open',
    #|  anonymous INTEGER NOT NULL DEFAULT 0,
    #|  result_visibility TEXT NOT NULL DEFAULT 'always',
    #|  allow_change_vote INTEGER NOT NULL DEFAULT 1,
    #|  min_choices INTEGER NOT NULL DEFAULT 1,
    #|  max_choices INTEGER NOT NULL DEFAULT 1,
    #|  deadline_at TEXT NOT NULL DEFAULT '',
    #|  confirmed_option_id TEXT NOT NULL DEFAULT '',
    #|  confirmed_at TEXT NOT NULL DEFAULT '',
    #|  public_enabled INTEGER NOT NULL DEFAULT 0,
    #|  public_mode TEXT NOT NULL DEFAULT 'vote',
    #|  share_token TEXT NOT NULL UNIQUE,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_by_name TEXT NOT NULL DEFAULT '',
    #|  created_by_avatar TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|CREATE TABLE poll_options (
    #|  id TEXT PRIMARY KEY,
    #|  poll_id TEXT NOT NULL,
    #|  label TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  slot_date TEXT NOT NULL DEFAULT '',
    #|  start_time TEXT NOT NULL DEFAULT '',
    #|  end_time TEXT NOT NULL DEFAULT '',
    #|  sort_order INTEGER NOT NULL DEFAULT 0
    #|);
    #|CREATE TABLE poll_votes (
    #|  id TEXT PRIMARY KEY,
    #|  poll_id TEXT NOT NULL,
    #|  voter_key TEXT NOT NULL,
    #|  voter_type TEXT NOT NULL DEFAULT 'user',
    #|  user_id INTEGER NOT NULL DEFAULT 0,
    #|  voter_name TEXT NOT NULL DEFAULT '',
    #|  voter_avatar TEXT NOT NULL DEFAULT '',
    #|  client_fingerprint TEXT NOT NULL DEFAULT '',
    #|  selected_options_json TEXT NOT NULL DEFAULT '[]',
    #|  ranked_options_json TEXT NOT NULL DEFAULT '[]',
    #|  schedule_choices_json TEXT NOT NULL DEFAULT '{}',
    #|  note TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL,
    #|  UNIQUE(poll_id, voter_key)
    #|);
    #|INSERT INTO polls VALUES ('legacy_1','老版本保留投票','','single','open',0,'always',1,1,1,'','','',0,'vote','tok_legacy_1',101,'林清风','',1000,1000);
    #|INSERT INTO poll_options VALUES ('lo_1','legacy_1','老选项 A','','','','',0);
    #|INSERT INTO poll_options VALUES ('lo_2','legacy_1','老选项 B','','','','',1);
    #|INSERT INTO poll_votes VALUES ('lv_1','legacy_1','u:101','user',101,'林清风','','','["lo_1"]','[]','{}','',1000,1000);
  let mut rem : StringView = legacy_sql[:]
  while true {
    match (conn.prepare_next(rem) catch { _ => None }) {
      None => break
      Some((st, rest)) => {
        while (st.step() catch { _ => false }) {
          ()
        }
        st.finalize() catch { _ => () }
        rem = rest
      }
    }
  }
  conn.close() catch { _ => () }

  // Re-open with Store::open -> must smoothly migrate and preserve legacy_1 + lv_1!
  let store = @polls_server.Store::open(db_path, skip_seed=true)
  defer store.close()
  let migrated = store.get_poll("legacy_1")
  assert_true(migrated is Some(_))
  let p = migrated.unwrap()
  assert_eq(p.title, "老版本保留投票")
  assert_eq(p.allow_add_option, false)
  assert_eq(p.target_user_ids.length(), 0)
  let votes = store.list_poll_votes("legacy_1")
  assert_eq(votes.length(), 1)
  assert_eq(votes[0].voter_name, "林清风")
  // Custom template table also ready
  let tpls = store.list_custom_templates()
  assert_eq(tpls.length(), 0)
}
