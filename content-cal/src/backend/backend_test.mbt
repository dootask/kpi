///|
/// End-to-end integration tests for the Content Cal MoonBit Native backend.

///|
fn make_test_user(
  uid : Int32,
  name : String,
  is_admin : Bool,
) -> @content_cal_server.AuthUser {
  {
    userid: uid,
    nickname: name,
    email: "user\{uid}@example.com",
    avatar: "",
    is_admin,
    token: "test_token_\{uid}",
  }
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
async fn http_post_bytes(
  base_url : String,
  path : String,
  headers : Map[@http.CaseInsensitiveString, String],
  body : Bytes,
) -> (@http.Response, String) {
  let client = @http.Client(base_url)
  defer client.close()
  client.request(@http.Post, path, extra_headers=headers)
  client.write(body)
  let resp = client.end_request()
  let data = client.read_all()
  (resp, data.text())
}

///|
async fn http_get_bytes(
  base_url : String,
  path : String,
  headers~ : Map[@http.CaseInsensitiveString, String] = Map([]),
) -> (@http.Response, Bytes) {
  let client = @http.Client(base_url)
  defer client.close()
  client.request(@http.Get, path, extra_headers=headers)
  let resp = client.end_request()
  let data = client.read_all()
  (resp, data.binary())
}

///|
fn auth_hdr(tok : String) -> Map[@http.CaseInsensitiveString, String] {
  let h : Map[@http.CaseInsensitiveString, String] = Map([])
  h["Authorization"] = "Bearer \{tok}"
  h
}

///|
async fn start_test_server(
  skip_seed~ : Bool = false,
) -> (@content_cal_server.AppState, @http.Server, Int, String) {
  let tmp_dir = @fs.tmpdir(prefix="content-cal-test")
  let uploads_dir = "\{tmp_dir}/uploads"
  let static_dir = "\{tmp_dir}/public"
  @fs.mkdir(uploads_dir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(static_dir, permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file(
    "\{static_dir}/index.html",
    @utf8.encode("<!doctype html><html><body>Content Cal Test</body></html>"),
  )
  let config : @content_cal_server.AppConfig = {
    db_path: "\{tmp_dir}/test.db",
    uploads_dir,
    static_dir,
    dootask_server: "http://127.0.0.1:9",
    app_id: "content-cal",
    app_secret: "",
    admin_user_ids: [1],
    remind_interval_ms: 60_000,
    skip_seed,
    version: "0.1.0",
    dev_bypass_auth: false,
  }
  let app = @content_cal_server.AppState::init(config)
  app.set_auth_hook(
    Some(fn(tok) {
      if tok == "admin_tok" {
        Some(make_test_user(1, "林思源", true))
      } else if tok == "member_tok" {
        Some(make_test_user(2, "陈知行", false))
      } else {
        None
      }
    }),
  )
  let addr = @socket.Addr::parse("127.0.0.1:0")
  let srv = @http.Server(addr, reuse_addr=true)
  let port = srv.addr.port()
  (app, srv, port, tmp_dir)
}

///|
fn parse_json_obj(raw : String) -> Map[String, Json] {
  let parsed = @json.parse(raw) catch { _ => return Map([]) }
  match parsed {
    Object(m) => m
    _ => Map([])
  }
}

///|
async test "seed data, skip_seed, channels/tags CRUD, and health check" {
  let (app, srv, port, tmp_dir) = start_test_server(skip_seed=false)
  let base = "http://127.0.0.1:\{port}"
  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))

    // 1. Health check (public)
    let (h_res, h_body) = http_req(base, @http.Get, "/api/health")
    assert_eq(h_res.code, 200)
    let h_obj = parse_json_obj(h_body)
    assert_eq(@content_cal_server.json_str(h_obj, "service", ""), "content-cal")

    // 2. Unauthorized without bearer token
    let (unauth_res, _) = http_req(base, @http.Get, "/api/me")
    assert_eq(unauth_res.code, 401)

    // 3. Authenticated /api/me verifies 7 seeded channels, 5 templates, 18 sensitive words, 3 campaigns, and 14 seeded contents (12 base + 2 derived)
    let (me_res, me_body) = http_req(
      base,
      @http.Get,
      "/api/me",
      headers=auth_hdr("admin_tok"),
    )
    assert_eq(me_res.code, 200)
    let me_obj = parse_json_obj(me_body)
    let ch_len = match me_obj.get("channels") {
      Some(Array(a)) => a.length()
      _ => 0
    }
    assert_eq(ch_len, 7)
    let tpl_len = match me_obj.get("templates") {
      Some(Array(a)) => a.length()
      _ => 0
    }
    assert_eq(tpl_len, 5)
    let sw_len = match me_obj.get("sensitiveWords") {
      Some(Array(a)) => a.length()
      _ => 0
    }
    assert_eq(sw_len, 18)
    let cmp_len = match me_obj.get("campaigns") {
      Some(Array(a)) => a.length()
      _ => 0
    }
    assert_eq(cmp_len, 3)
    let kpis = match me_obj.get("kpis") {
      Some(Object(m)) => m
      _ => Map([])
    }
    assert_eq(@content_cal_server.json_int(kpis, "total", 0), 14)
    assert_true(@content_cal_server.json_int(kpis, "overdue", 0) >= 2)

    // 4. Create & delete custom channel
    let (ch_res, ch_body) = http_req(
      base,
      @http.Post,
      "/api/channels",
      headers=auth_hdr("admin_tok"),
      body=Some(
        Json::object(
          Map([
            ("name", Json::string("知乎专栏")),
            ("platformType", Json::string("custom")),
            ("color", Json::string("#0066FF")),
          ]),
        ).stringify(),
      ),
    )
    assert_eq(ch_res.code, 201)
    let ch_obj = parse_json_obj(ch_body)
    let ch_id = match ch_obj.get("channel") {
      Some(Object(c)) => @content_cal_server.json_str(c, "id", "")
      _ => ""
    }
    assert_true(ch_id != "")
    let (del_res, _) = http_req(
      base,
      @http.Delete,
      "/api/channels/\{ch_id}",
      headers=auth_hdr("admin_tok"),
    )
    assert_eq(del_res.code, 200)
  })
  srv.close()
  app.close()
  @fs.rmdir(tmp_dir, recursive=true) catch { _ => () }

  // Verify skip_seed=true leaves contents & campaigns empty while keeping 7 channels, 5 templates, 18 sensitive words
  let (app2, srv2, _, tmp_dir2) = start_test_server(skip_seed=true)
  assert_eq(app2.store.list_channels().length(), 7)
  assert_eq(app2.store.list_templates().length(), 5)
  assert_eq(app2.store.list_sensitive_words().length(), 18)
  assert_eq(app2.store.list_campaigns().length(), 0)
  assert_eq(app2.store.list_contents().length(), 0)
  srv2.close()
  app2.close()
  @fs.rmdir(tmp_dir2, recursive=true) catch { _ => () }
}

///|
async test "full workflow: lifecycle review, publish link backfill, attachment guard, overdue dedup, analytics & public share" {
  let (app, srv, port, tmp_dir) = start_test_server(skip_seed=false)
  let notified : Array[(Int32, String)] = []
  app.set_notify_hook(
    Some(fn(uid, msg) {
      notified.push((uid, msg))
      true
    }),
  )
  let base = "http://127.0.0.1:\{port}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))

    // 1. Create a new content item in drafting stage
    let create_payload = Json::object(
      Map([
        ("title", Json::string("Q4 产品复盘深度文章")),
        ("status", Json::string("drafting")),
        ("priority", Json::string("high")),
        (
          "channelIds",
          Json::array([Json::string("ch_wechat"), Json::string("ch_blog")]),
        ),
        ("tags", Json::array([Json::string("产品发布")])),
        ("plannedAt", Json::string("2026-12-30T10:00")),
        ("summary", Json::string("对外可见的简要亮点说明")),
        ("body", Json::string("【内部草稿机密正文】不应出现在对外只读分享页")),
        ("writerUserid", Json::number(1.0)),
        ("writerName", Json::string("林思源")),
        ("ownerUserid", Json::number(1.0)),
        ("ownerName", Json::string("林思源")),
      ]),
    ).stringify()
    let (c_res, c_body) = http_req(
      base,
      @http.Post,
      "/api/contents",
      headers=auth_hdr("admin_tok"),
      body=Some(create_payload),
    )
    assert_eq(c_res.code, 201)
    let c_id = match parse_json_obj(c_body).get("content") {
      Some(Object(m)) => @content_cal_server.json_str(m, "id", "")
      _ => ""
    }
    assert_true(c_id != "")

    // 2. Submit for review -> Reject -> Approve
    let (r1, _) = http_req(
      base,
      @http.Post,
      "/api/contents/\{c_id}/transition",
      headers=auth_hdr("admin_tok"),
      body=Some(
        Json::object(
          Map([
            ("action", Json::string("submit_review")),
            ("comment", Json::string("初稿已完成，请审核")),
          ]),
        ).stringify(),
      ),
    )
    assert_eq(r1.code, 200)

    let (r2, r2_body) = http_req(
      base,
      @http.Post,
      "/api/contents/\{c_id}/transition",
      headers=auth_hdr("admin_tok"),
      body=Some(
        Json::object(
          Map([
            ("action", Json::string("reject")),
            ("comment", Json::string("内部审核意见：请补充第 3 节客户数据")),
          ]),
        ).stringify(),
      ),
    )
    assert_eq(r2.code, 200)
    let st_after_reject = match parse_json_obj(r2_body).get("content") {
      Some(Object(m)) => @content_cal_server.json_str(m, "status", "")
      _ => ""
    }
    assert_eq(st_after_reject, "drafting")

    let (r3, r3_body) = http_req(
      base,
      @http.Post,
      "/api/contents/\{c_id}/transition",
      headers=auth_hdr("admin_tok"),
      body=Some(
        Json::object(
          Map([
            ("action", Json::string("approve")),
            ("comment", Json::string("修改后通过，排期发布")),
          ]),
        ).stringify(),
      ),
    )
    assert_eq(r3.code, 200)
    let st_after_approve = match parse_json_obj(r3_body).get("content") {
      Some(Object(m)) => @content_cal_server.json_str(m, "status", "")
      _ => ""
    }
    assert_eq(st_after_approve, "scheduled")

    // 3. Backfill publish link with markPublished: true -> transitions to published
    let (pl_res, pl_body) = http_req(
      base,
      @http.Post,
      "/api/contents/\{c_id}/publish-links",
      headers=auth_hdr("admin_tok"),
      body=Some(
        Json::object(
          Map([
            ("channelId", Json::string("ch_wechat")),
            ("url", Json::string("https://mp.weixin.qq.com/s/q4-review-post")),
            ("views", Json::number(12800.0)),
            ("likes", Json::number(450.0)),
            ("comments", Json::number(62.0)),
            ("shares", Json::number(190.0)),
            ("markPublished", Json::boolean(true)),
          ]),
        ).stringify(),
      ),
    )
    assert_eq(pl_res.code, 200)
    let pl_content = match parse_json_obj(pl_body).get("content") {
      Some(Object(m)) => m
      _ => Map([])
    }
    assert_eq(@content_cal_server.json_str(pl_content, "status", ""), "published")

    // 4. Upload attachment: valid PNG passes, dangerous HTML blocked
    let png_magic = Bytes::from_array([
      b'\x89', b'P', b'N', b'G', b'\r', b'\n', b'\x1a', b'\n', b'\x00', b'\x00',
      b'\x00', b'\r', b'I', b'H', b'D', b'R',
    ])
    let boundary = "----ContentCalTestBoundary"
    let head_bytes = @utf8.encode(
      "--\{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"cover.png\"\r\nContent-Type: image/png\r\n\r\n",
    )
    let tail_bytes = @utf8.encode("\r\n--\{boundary}--\r\n")
    let buf : Array[Byte] = []
    for b in head_bytes {
      buf.push(b)
    }
    for b in png_magic {
      buf.push(b)
    }
    for b in tail_bytes {
      buf.push(b)
    }
    let up_hdr = auth_hdr("admin_tok")
    up_hdr["Content-Type"] = "multipart/form-data; boundary=\{boundary}"
    let (up_res, up_body) = http_post_bytes(
      base,
      "/api/contents/\{c_id}/attachments",
      up_hdr,
      Bytes::from_array(buf),
    )
    assert_eq(up_res.code, 201)
    let att_obj = match parse_json_obj(up_body).get("attachment") {
      Some(Object(m)) => m
      _ => Map([])
    }
    assert_true(@content_cal_server.json_str(att_obj, "previewUrl", "") != "")
    assert_true(@content_cal_server.json_bool(att_obj, "isImage", false))

    // Blocked dangerous script file
    let bad_hdr = auth_hdr("admin_tok")
    bad_hdr["Content-Type"] = "multipart/form-data; boundary=\{boundary}"
    let bad_bytes = @utf8.encode(
      "--\{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"evil.html\"\r\nContent-Type: text/html\r\n\r\n<script>alert(1)</script>\r\n--\{boundary}--\r\n",
    )
    let (bad_res, _) = http_post_bytes(
      base,
      "/api/contents/\{c_id}/attachments",
      bad_hdr,
      bad_bytes,
    )
    assert_eq(bad_res.code, 400)

    // 5. Overdue scan triggers reminders once and deduplicates on immediate second run
    let (scan1_res, scan1_body) = http_req(
      base,
      @http.Post,
      "/api/overdue/scan",
      headers=auth_hdr("admin_tok"),
      body=Some("{}"),
    )
    assert_eq(scan1_res.code, 200)
    let s1 = parse_json_obj(scan1_body)
    assert_true(@content_cal_server.json_int(s1, "overdueCount", 0) >= 2)
    assert_eq(
      @content_cal_server.json_int(s1, "remindedCount", 0),
      @content_cal_server.json_int(s1, "overdueCount", 0),
    )
    assert_true(notified.length() >= 2)

    let (scan2_res, scan2_body) = http_req(
      base,
      @http.Post,
      "/api/overdue/scan",
      headers=auth_hdr("admin_tok"),
      body=Some("{}"),
    )
    assert_eq(scan2_res.code, 200)
    let s2 = parse_json_obj(scan2_body)
    assert_eq(@content_cal_server.json_int(s2, "remindedCount", 0), 0)

    // 6. Analytics & CSV export (with UTF-8 BOM)
    let (ana_res, ana_body) = http_req(
      base,
      @http.Get,
      "/api/analytics?months=6",
      headers=auth_hdr("admin_tok"),
    )
    assert_eq(ana_res.code, 200)
    let ana_obj = parse_json_obj(ana_body)
    assert_true(ana_obj.get("monthly") is Some(Array(_)))
    assert_true(ana_obj.get("channels") is Some(Array(_)))
    assert_true(ana_obj.get("members") is Some(Array(_)))

    let (csv_res, csv_bytes) = http_get_bytes(
      base,
      "/api/analytics/export.csv",
      headers=auth_hdr("admin_tok"),
    )
    assert_eq(csv_res.code, 200)
    assert_true(
      csv_bytes.length() >= 3 &&
      csv_bytes[0] == b'\xEF' &&
      csv_bytes[1] == b'\xBB' &&
      csv_bytes[2] == b'\xBF',
    )

    // 7. Public read-only share hides internal body & reviews, supports passcode gate
    let (pub_res, pub_text) = http_req(
      base,
      @http.Get,
      "/api/public/shares/demo-schedule",
    )
    assert_eq(pub_res.code, 200)
    assert_true(!pub_text.contains("内部草稿机密正文"))
    assert_true(!pub_text.contains("内部审核意见"))
    assert_true(pub_text.contains("Q4 产品复盘深度文章"))

    // Create passcode-protected share link
    let (sh_res, sh_body) = http_req(
      base,
      @http.Post,
      "/api/shares",
      headers=auth_hdr("admin_tok"),
      body=Some(
        Json::object(
          Map([
            ("title", Json::string("客户专属排期")),
            ("enabled", Json::boolean(true)),
            ("passcode", Json::string("2027")),
            ("channelIds", Json::array([Json::string("ch_wechat")])),
          ]),
        ).stringify(),
      ),
    )
    assert_eq(sh_res.code, 201)
    let sh_token = match parse_json_obj(sh_body).get("share") {
      Some(Object(m)) => @content_cal_server.json_str(m, "token", "")
      _ => ""
    }
    let (gate_res, gate_body) = http_req(
      base,
      @http.Get,
      "/api/public/shares/\{sh_token}",
    )
    assert_eq(gate_res.code, 200)
    assert_true(
      @content_cal_server.json_bool(
        parse_json_obj(gate_body),
        "requiresPasscode",
        false,
      ),
    )

    let (wrong_res, _) = http_req(
      base,
      @http.Get,
      "/api/public/shares/\{sh_token}?passcode=0000",
    )
    assert_eq(wrong_res.code, 401)

    let (ok_res, ok_body) = http_req(
      base,
      @http.Get,
      "/api/public/shares/\{sh_token}?passcode=2027",
    )
    assert_eq(ok_res.code, 200)
    assert_true(
      !@content_cal_server.json_bool(
        parse_json_obj(ok_body),
        "requiresPasscode",
        true,
      ),
    )
  })
  srv.close()
  app.close()
  @fs.rmdir(tmp_dir, recursive=true) catch { _ => () }
}

///|
async test "multi-channel derive with attachment inheritance, family metrics, and reschedule" {
  let (app, srv, port, tmp_dir) = start_test_server(skip_seed=false)
  let base = "http://127.0.0.1:\{port}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))

    // 1. Create a master content item under a campaign
    let (c_res, c_body) = http_req(
      base,
      @http.Post,
      "/api/contents",
      headers=auth_hdr("admin_tok"),
      body=Some(
        Json::object(
          Map([
            ("title", Json::string("春季全域新品发布主选题")),
            ("status", Json::string("drafting")),
            ("priority", Json::string("high")),
            ("campaignId", Json::string("cmp_winter_launch")),
            ("channelIds", Json::array([Json::string("ch_wechat")])),
            ("tags", Json::array([Json::string("产品发布")])),
            ("plannedAt", Json::string("2026-12-30T14:30")),
            ("summary", Json::string("主选题核心卖点摘要")),
            ("body", Json::string("主选题深度正文素材")),
            ("ownerUserid", Json::number(1.0)),
            ("ownerName", Json::string("林思源")),
          ]),
        ).stringify(),
      ),
    )
    assert_eq(c_res.code, 201)
    let master_id = match parse_json_obj(c_body).get("content") {
      Some(Object(m)) => @content_cal_server.json_str(m, "id", "")
      _ => ""
    }
    assert_true(master_id != "")

    // 2. Upload an image attachment on the master
    let png_magic = Bytes::from_array([
      b'\x89', b'P', b'N', b'G', b'\r', b'\n', b'\x1a', b'\n', b'\x00', b'\x00',
      b'\x00', b'\r', b'I', b'H', b'D', b'R',
    ])
    let boundary = "----DeriveTestBoundary"
    let head_bytes = @utf8.encode(
      "--\{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"hero.png\"\r\nContent-Type: image/png\r\n\r\n",
    )
    let tail_bytes = @utf8.encode("\r\n--\{boundary}--\r\n")
    let buf : Array[Byte] = []
    for b in head_bytes {
      buf.push(b)
    }
    for b in png_magic {
      buf.push(b)
    }
    for b in tail_bytes {
      buf.push(b)
    }
    let up_hdr = auth_hdr("admin_tok")
    up_hdr["Content-Type"] = "multipart/form-data; boundary=\{boundary}"
    let (up_res, _) = http_post_bytes(
      base,
      "/api/contents/\{master_id}/attachments",
      up_hdr,
      Bytes::from_array(buf),
    )
    assert_eq(up_res.code, 201)

    // 3. Batch derive 2 channel child schedules
    let (d_res, d_body) = http_req(
      base,
      @http.Post,
      "/api/contents/\{master_id}/derive",
      headers=auth_hdr("admin_tok"),
      body=Some(
        Json::object(
          Map([
            ("copyAttachments", Json::boolean(true)),
            (
              "targets",
              Json::array([
                Json::object(
                  Map([
                    ("channelId", Json::string("ch_xhs")),
                    ("titlePrefix", Json::string("【小红书图文】")),
                    ("plannedAt", Json::string("2026-12-31T18:00")),
                    ("ownerUserid", Json::number(2.0)),
                    ("ownerName", Json::string("陈知行")),
                  ]),
                ),
                Json::object(
                  Map([
                    ("channelId", Json::string("ch_douyin")),
                    ("titlePrefix", Json::string("【抖音口播】")),
                    ("plannedAt", Json::string("2027-01-01T19:00")),
                  ]),
                ),
              ]),
            ),
          ]),
        ).stringify(),
      ),
    )
    assert_eq(d_res.code, 201)
    let d_obj = parse_json_obj(d_body)
    let master_obj = match d_obj.get("master") {
      Some(Object(m)) => m
      _ => Map([])
    }
    assert_true(@content_cal_server.json_bool(master_obj, "isMaster", false))
    assert_eq(@content_cal_server.json_int(master_obj, "childCount", 0), 2)

    let derived_arr = match d_obj.get("derived") {
      Some(Array(a)) => a
      _ => []
    }
    assert_eq(derived_arr.length(), 2)
    let child1 = match derived_arr[0] {
      Object(m) => m
      _ => Map([])
    }
    let child1_id = @content_cal_server.json_str(child1, "id", "")
    assert_eq(
      @content_cal_server.json_str(child1, "parentId", ""),
      master_id,
    )
    assert_eq(
      @content_cal_server.json_str(child1, "campaignId", ""),
      "cmp_winter_launch",
    )
    assert_eq(@content_cal_server.json_int(child1, "attachmentCount", 0), 1)
    assert_true(
      @content_cal_server.json_str(child1, "title", "").has_prefix(
        "【小红书图文】",
      ),
    )

    // 4. Deriving from a child is rejected
    let (bad_d, _) = http_req(
      base,
      @http.Post,
      "/api/contents/\{child1_id}/derive",
      headers=auth_hdr("admin_tok"),
      body=Some(
        Json::object(
          Map([
            (
              "targets",
              Json::array([
                Json::object(Map([("channelId", Json::string("ch_blog"))])),
              ]),
            ),
          ]),
        ).stringify(),
      ),
    )
    assert_eq(bad_d.code, 400)

    // 5. Add publish link on child1 & verify master familyMetrics aggregates it
    let (pl_res, _) = http_req(
      base,
      @http.Post,
      "/api/contents/\{child1_id}/publish-links",
      headers=auth_hdr("admin_tok"),
      body=Some(
        Json::object(
          Map([
            ("channelId", Json::string("ch_xhs")),
            ("url", Json::string("https://www.xiaohongshu.com/explore/derived1")),
            ("views", Json::number(8500.0)),
            ("likes", Json::number(320.0)),
            ("comments", Json::number(45.0)),
            ("shares", Json::number(110.0)),
            ("markPublished", Json::boolean(true)),
          ]),
        ).stringify(),
      ),
    )
    assert_eq(pl_res.code, 200)

    let (det_res, det_body) = http_req(
      base,
      @http.Get,
      "/api/contents/\{master_id}",
      headers=auth_hdr("admin_tok"),
    )
    assert_eq(det_res.code, 200)
    let det_obj = parse_json_obj(det_body)
    let fm = match det_obj.get("familyMetrics") {
      Some(Object(m)) => m
      _ => Map([])
    }
    assert_eq(@content_cal_server.json_int(fm, "totalChildren", 0), 2)
    assert_eq(@content_cal_server.json_int(fm, "publishedChildren", 0), 1)
    assert_eq(@content_cal_server.json_int(fm, "totalViews", 0), 8500)
    assert_eq(@content_cal_server.json_int(fm, "totalLikes", 0), 320)

    // 6. PATCH /api/contents/:id/reschedule preserves HH:mm (14:30) when moving date
    let (rs1, rs1_body) = http_req(
      base,
      @http.Patch,
      "/api/contents/\{master_id}/reschedule",
      headers=auth_hdr("admin_tok"),
      body=Some(
        Json::object(Map([("plannedDate", Json::string("2027-01-05"))])).stringify(),
      ),
    )
    assert_eq(rs1.code, 200)
    let rs1_content = match parse_json_obj(rs1_body).get("content") {
      Some(Object(m)) => m
      _ => Map([])
    }
    assert_eq(
      @content_cal_server.json_str(rs1_content, "plannedAt", ""),
      "2027-01-05T14:30",
    )

    // Shift by deltaDays (+3 days -> 2027-01-08T14:30)
    let (rs2, rs2_body) = http_req(
      base,
      @http.Patch,
      "/api/contents/\{master_id}/reschedule",
      headers=auth_hdr("admin_tok"),
      body=Some(Json::object(Map([("deltaDays", Json::number(3.0))])).stringify()),
    )
    assert_eq(rs2.code, 200)
    let rs2_content = match parse_json_obj(rs2_body).get("content") {
      Some(Object(m)) => m
      _ => Map([])
    }
    assert_eq(
      @content_cal_server.json_str(rs2_content, "plannedAt", ""),
      "2027-01-08T14:30",
    )
  })
  srv.close()
  app.close()
  @fs.rmdir(tmp_dir, recursive=true) catch { _ => () }
}

///|
async test "templates CRUD, sensitive words CRUD, compliance check, campaigns CRUD & cross-month analytics" {
  let (app, srv, port, tmp_dir) = start_test_server(skip_seed=false)
  let base = "http://127.0.0.1:\{port}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))

    // 1. Templates CRUD
    let (t_list, t_list_body) = http_req(
      base,
      @http.Get,
      "/api/templates",
      headers=auth_hdr("admin_tok"),
    )
    assert_eq(t_list.code, 200)
    let tpls = match parse_json_obj(t_list_body).get("templates") {
      Some(Array(a)) => a
      _ => []
    }
    assert_eq(tpls.length(), 5)

    let (t_cr, t_cr_body) = http_req(
      base,
      @http.Post,
      "/api/templates",
      headers=auth_hdr("admin_tok"),
      body=Some(
        Json::object(
          Map([
            ("name", Json::string("双语新闻通稿模板")),
            ("category", Json::string("release")),
            ("description", Json::string("品牌公关标准结构")),
            ("defaultChannelIds", Json::array([Json::string("ch_blog")])),
            ("bodyTemplate", Json::string("一、新闻导语\n二、核心发布")),
          ]),
        ).stringify(),
      ),
    )
    assert_eq(t_cr.code, 201)
    let tid = match parse_json_obj(t_cr_body).get("template") {
      Some(Object(m)) => @content_cal_server.json_str(m, "id", "")
      _ => ""
    }
    assert_true(tid != "")

    let (t_up, _) = http_req(
      base,
      @http.Put,
      "/api/templates/\{tid}",
      headers=auth_hdr("admin_tok"),
      body=Some(
        Json::object(
          Map([
            ("name", Json::string("双语新闻通稿模板 V2")),
            ("category", Json::string("release")),
            ("bodyTemplate", Json::string("更新后正文结构")),
          ]),
        ).stringify(),
      ),
    )
    assert_eq(t_up.code, 200)

    let (t_del, _) = http_req(
      base,
      @http.Delete,
      "/api/templates/\{tid}",
      headers=auth_hdr("admin_tok"),
    )
    assert_eq(t_del.code, 200)

    // 2. Sensitive words CRUD + Compliance Check
    let (w_cr, w_cr_body) = http_req(
      base,
      @http.Post,
      "/api/sensitive-words",
      headers=auth_hdr("admin_tok"),
      body=Some(
        Json::object(
          Map([
            ("word", Json::string("独家绝密")),
            ("severity", Json::string("high")),
            ("category", Json::string("brand")),
            ("suggestion", Json::string("精选分享")),
          ]),
        ).stringify(),
      ),
    )
    assert_eq(w_cr.code, 201)
    let wid = match parse_json_obj(w_cr_body).get("word") {
      Some(Object(m)) => @content_cal_server.json_str(m, "id", "")
      _ => ""
    }
    assert_true(wid != "")

    // Duplicate word rejected with 409
    let (w_dup, _) = http_req(
      base,
      @http.Post,
      "/api/sensitive-words",
      headers=auth_hdr("admin_tok"),
      body=Some(
        Json::object(Map([("word", Json::string("独家绝密"))])).stringify(),
      ),
    )
    assert_eq(w_dup.code, 409)

    // Compliance scan detects both built-in and custom words
    let (chk_res, chk_body) = http_req(
      base,
      @http.Post,
      "/api/compliance/check",
      headers=auth_hdr("admin_tok"),
      body=Some(
        Json::object(
          Map([
            ("title", Json::string("全网最低！国家级新品首发")),
            ("summary", Json::string("必备效率方案")),
            ("body", Json::string("独家绝密内部资料，绝对有效")),
          ]),
        ).stringify(),
      ),
    )
    assert_eq(chk_res.code, 200)
    let chk_obj = parse_json_obj(chk_body)
    assert_true(!@content_cal_server.json_bool(chk_obj, "passed", true))
    assert_true(@content_cal_server.json_int(chk_obj, "highCount", 0) >= 4)
    assert_true(@content_cal_server.json_int(chk_obj, "mediumCount", 0) >= 1)

    let (w_del, _) = http_req(
      base,
      @http.Delete,
      "/api/sensitive-words/\{wid}",
      headers=auth_hdr("admin_tok"),
    )
    assert_eq(w_del.code, 200)

    // 3. Campaigns CRUD & Analytics multi-range retrospective
    let (cmp_cr, cmp_cr_body) = http_req(
      base,
      @http.Post,
      "/api/campaigns",
      headers=auth_hdr("admin_tok"),
      body=Some(
        Json::object(
          Map([
            ("name", Json::string("夏季增长攻坚战役")),
            ("startDate", Json::string("2027-06-01")),
            ("endDate", Json::string("2027-06-30")),
            ("targetCount", Json::number(8.0)),
            ("targetViews", Json::number(150000.0)),
            ("color", Json::string("#8A63D2")),
            ("status", Json::string("planning")),
          ]),
        ).stringify(),
      ),
    )
    assert_eq(cmp_cr.code, 201)
    let cmp_id = match parse_json_obj(cmp_cr_body).get("campaign") {
      Some(Object(m)) => @content_cal_server.json_str(m, "id", "")
      _ => ""
    }
    assert_true(cmp_id != "")

    let (ana_res, ana_body) = http_req(
      base,
      @http.Get,
      "/api/analytics?range=90d",
      headers=auth_hdr("admin_tok"),
    )
    assert_eq(ana_res.code, 200)
    let ana_obj = parse_json_obj(ana_body)
    assert_eq(@content_cal_server.json_str(ana_obj, "range", ""), "90d")
    let cmp_stats = match ana_obj.get("campaigns") {
      Some(Array(a)) => a
      _ => []
    }
    assert_eq(cmp_stats.length(), 4)

    // CSV export includes campaign retrospective & BOM
    let (csv_res, csv_bytes) = http_get_bytes(
      base,
      "/api/analytics/export.csv?range=all",
      headers=auth_hdr("admin_tok"),
    )
    assert_eq(csv_res.code, 200)
    assert_true(
      csv_bytes.length() >= 3 &&
      csv_bytes[0] == b'\xEF' &&
      csv_bytes[1] == b'\xBB' &&
      csv_bytes[2] == b'\xBF',
    )
    let csv_text = @utf8.decode(csv_bytes) catch { _ => "" }
    assert_true(csv_text.contains("营销战役复盘汇总"))
    assert_true(csv_text.contains("冬季版本全域发布战役"))

    // Delete campaign unlinks contents cleanly
    let (cmp_del, _) = http_req(
      base,
      @http.Delete,
      "/api/campaigns/\{cmp_id}",
      headers=auth_hdr("admin_tok"),
    )
    assert_eq(cmp_del.code, 200)
  })
  srv.close()
  app.close()
  @fs.rmdir(tmp_dir, recursive=true) catch { _ => () }
}

///|
async test "idempotent migration from legacy v0.1.0 SQLite schema preserves all existing data" {
  let tmp_dir = @fs.tmpdir(prefix="content-cal-mig-test")
  let db_path = "\{tmp_dir}/legacy.db"

  // 1. Create a legacy v0.1.0 DB WITHOUT parent_id, is_master, campaign_id, content_templates, sensitive_words, campaigns
  let conn = @sqlite3.Connection::open(db_path)
  let legacy_sql =
    #|PRAGMA journal_mode = WAL;
    #|CREATE TABLE channels (
    #|  id TEXT PRIMARY KEY, name TEXT NOT NULL, platform_type TEXT NOT NULL DEFAULT 'custom',
    #|  color TEXT NOT NULL DEFAULT '#2F7AE5', sort_order INTEGER NOT NULL DEFAULT 0,
    #|  is_default INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
    #|);
    #|CREATE TABLE tags (
    #|  id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, color TEXT NOT NULL DEFAULT '#2F7AE5', created_at INTEGER NOT NULL
    #|);
    #|CREATE TABLE contents (
    #|  id TEXT PRIMARY KEY, code TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'idea',
    #|  priority TEXT NOT NULL DEFAULT 'medium', channel_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  tags_json TEXT NOT NULL DEFAULT '[]', planned_at TEXT NOT NULL DEFAULT '', planned_ts INTEGER NOT NULL DEFAULT 0,
    #|  published_at TEXT NOT NULL DEFAULT '', published_ts INTEGER NOT NULL DEFAULT 0,
    #|  summary TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '',
    #|  writer_userid INTEGER NOT NULL DEFAULT 0, writer_name TEXT NOT NULL DEFAULT '', writer_avatar TEXT NOT NULL DEFAULT '',
    #|  reviewer_userid INTEGER NOT NULL DEFAULT 0, reviewer_name TEXT NOT NULL DEFAULT '', reviewer_avatar TEXT NOT NULL DEFAULT '',
    #|  owner_userid INTEGER NOT NULL DEFAULT 0, owner_name TEXT NOT NULL DEFAULT '', owner_avatar TEXT NOT NULL DEFAULT '',
    #|  overdue_reminded_at INTEGER NOT NULL DEFAULT 0, remind_count INTEGER NOT NULL DEFAULT 0,
    #|  created_by INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
    #|);
    #|CREATE TABLE content_attachments (
    #|  id TEXT PRIMARY KEY, content_id TEXT NOT NULL, filename TEXT NOT NULL, stored_name TEXT NOT NULL,
    #|  content_type TEXT NOT NULL, size INTEGER NOT NULL DEFAULT 0, is_image INTEGER NOT NULL DEFAULT 0,
    #|  uploaded_by INTEGER NOT NULL DEFAULT 0, uploaded_by_name TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL
    #|);
    #|CREATE TABLE content_reviews (
    #|  id TEXT PRIMARY KEY, content_id TEXT NOT NULL, action TEXT NOT NULL, from_status TEXT NOT NULL DEFAULT '',
    #|  to_status TEXT NOT NULL DEFAULT '', comment TEXT NOT NULL DEFAULT '', operator_userid INTEGER NOT NULL DEFAULT 0,
    #|  operator_name TEXT NOT NULL DEFAULT '', operator_avatar TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL
    #|);
    #|CREATE TABLE publish_links (
    #|  id TEXT PRIMARY KEY, content_id TEXT NOT NULL, channel_id TEXT NOT NULL, url TEXT NOT NULL,
    #|  views INTEGER NOT NULL DEFAULT 0, likes INTEGER NOT NULL DEFAULT 0, comments INTEGER NOT NULL DEFAULT 0,
    #|  shares INTEGER NOT NULL DEFAULT 0, snapshot_at TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
    #|);
    #|CREATE TABLE share_links (
    #|  id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
    #|  enabled INTEGER NOT NULL DEFAULT 1, passcode TEXT NOT NULL DEFAULT '', channel_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  statuses_json TEXT NOT NULL DEFAULT '[]', created_by INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
    #|);
    #|CREATE TABLE meta_flags (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    #|INSERT INTO meta_flags (key, value) VALUES ('channels_seeded', '1'), ('sample_seeded', '1'), ('content_seq', '200');
    #|INSERT INTO channels VALUES ('ch_wechat', '公众号', 'wechat_mp', '#07C160', 1, 1, 1000, 1000);
    #|INSERT INTO contents VALUES (
    #|  'cnt_legacy_1', 'CC-200', '旧版存量重要排期', 'published', 'high', '["ch_wechat"]', '["品牌故事"]',
    #|  '2026-12-01T10:00', 1764583200000, '2026-12-01T10:00', 1764583200000,
    #|  '存量摘要', '存量正文', 1, '林思源', '', 2, '陈知行', '', 1, '林思源', '',
    #|  0, 0, 1, 1000, 1000
    #|);
    #|INSERT INTO publish_links VALUES ('pl_leg_1', 'cnt_legacy_1', 'ch_wechat', 'https://mp.weixin.qq.com/s/legacy', 9999, 300, 20, 50, '2026-12-01', 1000, 1000);
    #|INSERT INTO share_links VALUES ('shr_leg_1', 'legacy-token-xyz', '旧版公开链接', '', 1, '', '[]', '[]', 1, 1000, 1000);
  let mut rem : StringView = legacy_sql[:]
  while true {
    match conn.prepare_next(rem) {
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
  conn.close()

  // 2. Open with upgraded Store::open -> must migrate smoothly without losing any legacy row
  let store1 = @content_cal_server.Store::open(db_path, skip_seed=false)
  let leg = store1.get_content_by_id("cnt_legacy_1")
  assert_true(leg is Some(_))
  match leg {
    Some(rec) => {
      assert_eq(rec.title, "旧版存量重要排期")
      assert_eq(rec.parent_id, "")
      assert_eq(rec.is_master, false)
      assert_eq(rec.publish_links.length(), 1)
      assert_eq(rec.publish_links[0].views, 9999)
    }
    None => ()
  }
  assert_true(store1.get_share_by_token("legacy-token-xyz") is Some(_))
  assert_eq(store1.list_templates().length(), 5)
  assert_eq(store1.list_sensitive_words().length(), 18)
  assert_eq(store1.list_campaigns().length(), 3)
  store1.close()

  // 3. Re-open a second time -> strictly idempotent (zero duplicates)
  let store2 = @content_cal_server.Store::open(db_path, skip_seed=false)
  assert_eq(store2.list_templates().length(), 5)
  assert_eq(store2.list_sensitive_words().length(), 18)
  assert_eq(store2.list_campaigns().length(), 3)
  assert_eq(store2.list_contents().length(), 1)
  store2.close()

  @fs.rmdir(tmp_dir, recursive=true) catch { _ => () }
}

///|
async test "unified-search protocol: auth, contents & campaigns, bilingual tags, pagination & clamping" {
  let (app, srv, port, tmp_dir) = start_test_server(skip_seed=false)
  let base = "http://127.0.0.1:\{port}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))

    // 1. Unauthenticated request returns 401
    let (r401, _) = http_req(base, @http.Get, "/api/unified-search?term=CC")
    assert_eq(r401.code, 401)

    // 2. Empty term returns empty entries, isPaginated=false, cursor=null
    let (r_empty, b_empty) = http_req(
      base,
      @http.Get,
      "/api/unified-search?term=",
      headers=auth_hdr("admin_tok"),
    )
    assert_eq(r_empty.code, 200)
    let o_empty = parse_json_obj(b_empty)
    match o_empty.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("expected empty entries array")
    }
    assert_eq(o_empty.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(o_empty.get("cursor"), Some(Json::null()))

    // 3. Term search hits seeded contents with open.query.content_id and valid bilingual tags (zh)
    let (r_zh, b_zh) = http_req(
      base,
      @http.Get,
      "/api/unified-search?term=CC-1&limit=2",
      headers=auth_hdr("admin_tok"),
    )
    assert_eq(r_zh.code, 200)
    let o_zh = parse_json_obj(b_zh)
    assert_eq(o_zh.get("isPaginated"), Some(Json::boolean(true)))
    assert_eq(o_zh.get("cursor"), Some(Json::string("2")))
    match o_zh.get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 2)
        match arr[0] {
          Object(e) => {
            assert_true(@content_cal_server.json_str(e, "id", "") != "")
            assert_true(@content_cal_server.json_str(e, "title", "") != "")
            assert_true(@content_cal_server.json_str(e, "activity", "") != "")
            match e.get("tags") {
              Some(Array(tgs)) => assert_true(tgs.length() >= 1 && tgs.length() <= 3)
              _ => abort("expected tags array")
            }
            match e.get("open") {
              Some(Object(op)) => {
                assert_eq(op.get("key"), Some(Json::string("home")))
                match op.get("query") {
                  Some(Object(q)) =>
                    assert_true(q.get("content_id") is Some(Json::String(_)))
                  _ => abort("missing open.query")
                }
              }
              _ => abort("missing open object")
            }
          }
          _ => abort("entry not object")
        }
      }
      _ => abort("expected entries array")
    }

    // 4. Cursor page 2 and `q` fallback with English Accept-Language
    let en_hdr = auth_hdr("member_tok")
    en_hdr["Accept-Language"] = "en-US,en;q=0.9"
    let (r_en, b_en) = http_req(
      base,
      @http.Get,
      "/api/unified-search?q=CC-113&limit=5",
      headers=en_hdr,
    )
    assert_eq(r_en.code, 200)
    assert_true(b_en.contains("Published"))
    assert_true(b_en.contains("cnt_seed_03_xhs"))

    // 5. Campaign search returns open.query.campaign_id with bilingual tag
    let (r_cmp, b_cmp) = http_req(
      base,
      @http.Get,
      "/api/unified-search?term=%E6%96%B0%E5%B9%B4%E7%AD%94%E8%B0%A2",
      headers=en_hdr,
    )
    assert_eq(r_cmp.code, 200)
    assert_true(b_cmp.contains("campaign_id"))
    assert_true(b_cmp.contains("Campaign"))

    // 6. Pagination limit clamping (limit=0 -> 1, cursor beyond total -> empty)
    let (r_clamp, b_clamp) = http_req(
      base,
      @http.Get,
      "/api/unified-search?term=CC-1&limit=0&cursor=0",
      headers=auth_hdr("admin_tok"),
    )
    assert_eq(r_clamp.code, 200)
    match parse_json_obj(b_clamp).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 1)
      _ => abort("expected clamped limit=1")
    }
    let (r_end, b_end) = http_req(
      base,
      @http.Get,
      "/api/unified-search?term=CC-1&limit=10&cursor=999",
      headers=auth_hdr("admin_tok"),
    )
    assert_eq(r_end.code, 200)
    let o_end = parse_json_obj(b_end)
    assert_eq(o_end.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(o_end.get("cursor"), Some(Json::null()))
    match o_end.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("expected empty entries past cursor end")
    }
  })

  srv.close()
  app.close()
  @fs.rmdir(tmp_dir, recursive=true) catch { _ => () }
}
