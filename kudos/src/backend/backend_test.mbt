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
fn build_multipart_body(
  boundary : String,
  fields : Array[(String, String)],
  file_part? : (String, String, String, Bytes),
) -> Bytes {
  let out : Array[Byte] = []
  let push_str = (s : String) => {
    let b = @utf8.encode(s)
    for i in 0..<b.length() {
      out.push(b[i])
    }
  }
  for pair in fields {
    let (k, v) = pair
    push_str("--\{boundary}\r\n")
    push_str("Content-Disposition: form-data; name=\"\{k}\"\r\n\r\n")
    push_str("\{v}\r\n")
  }
  if file_part is Some((field_name, filename, content_type, data)) {
    push_str("--\{boundary}\r\n")
    push_str(
      "Content-Disposition: form-data; name=\"\{field_name}\"; filename=\"\{filename}\"\r\n",
    )
    push_str("Content-Type: \{content_type}\r\n\r\n")
    for i in 0..<data.length() {
      out.push(data[i])
    }
    push_str("\r\n")
  }
  push_str("--\{boundary}--\r\n")
  Bytes::from_array(out)
}

///|
fn multipart_headers(
  boundary : String,
  token? : String,
) -> Map[@http.CaseInsensitiveString, String] {
  let h : Map[@http.CaseInsensitiveString, String] = Map([])
  h[@http.CaseInsensitiveString("Content-Type")] = "multipart/form-data; boundary=\{boundary}"
  if token is Some(t) {
    h[@http.CaseInsensitiveString("Authorization")] = "Bearer \{t}"
  }
  h
}

///|
fn test_admin() -> @kudos_server.AuthUser {
  {
    userid: 1,
    nickname: "许若涵HR",
    email: "hr@dootask.local",
    avatar: "",
    is_admin: true,
    token: "dta_admin",
  }
}

///|
fn test_alice() -> @kudos_server.AuthUser {
  {
    userid: 101,
    nickname: "林知夏",
    email: "alice@dootask.local",
    avatar: "",
    is_admin: false,
    token: "dta_alice",
  }
}

///|
fn test_bob() -> @kudos_server.AuthUser {
  {
    userid: 102,
    nickname: "周明远",
    email: "bob@dootask.local",
    avatar: "",
    is_admin: false,
    token: "dta_bob",
  }
}

///|
fn test_carol() -> @kudos_server.AuthUser {
  {
    userid: 103,
    nickname: "陈思琪",
    email: "carol@dootask.local",
    avatar: "",
    is_admin: false,
    token: "dta_carol",
  }
}

///|
async fn with_test_server(
  skip_seed~ : Bool = false,
  monthly_allowance~ : Int32 = 100,
  wall_dialog_id~ : Int32 = 8801,
  run : async (
    @kudos_server.AppState,
    String,
    Array[(Int32, String)],
    Array[(Int32, Int32)],
  ) -> Unit,
) -> Unit {
  let tmp = @fs.tmpdir(prefix="kudos_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })

  let sdir = "\{tmp}/public"
  let udir = "\{tmp}/uploads"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir("\{sdir}/assets", permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(udir, permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file(
    "\{sdir}/index.html",
    "<!doctype html><html><body>Kudos SPA</body></html>",
  )
  @fs.write_file("\{sdir}/assets/app.js", "console.log('kudos');")
  @fs.write_file("\{sdir}/assets/app.js.br", "BROTLI_KUDOS_PAYLOAD")
  @fs.write_file("\{sdir}/assets/app.js.gz", "GZIP_KUDOS_PAYLOAD")

  let config : @kudos_server.AppConfig = {
    db_path: "\{tmp}/kudos.db",
    uploads_dir: udir,
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "kudos",
    app_secret: "",
    admin_user_ids: [1],
    default_monthly_allowance: monthly_allowance,
    default_wall_dialog_id: wall_dialog_id,
    skip_seed,
    version: "0.1.0",
    dev_bypass_auth: false,
  }
  let app = @kudos_server.AppState::init(config)
  defer app.close()

  let sent : Array[(Int32, String)] = []
  let badges : Array[(Int32, Int32)] = []

  app.set_auth_hook(
    Some(tok => {
      match tok {
        "dta_admin" => Some(test_admin())
        "dta_alice" => Some(test_alice())
        "dta_bob" => Some(test_bob())
        "dta_carol" => Some(test_carol())
        _ => None
      }
    }),
  )
  app.set_notify_hook(
    Some((uid, text) => {
      sent.push((uid, text))
      true
    }),
  )
  app.set_badge_hook(
    Some((uid, count) => {
      badges.push((uid, count))
    }),
  )

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  defer srv.close()
  let port = srv.addr.port()
  let base_url = "http://127.0.0.1:\{port}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))
    run(app, base_url, sent, badges)
  })
}

///|
async test "seed data, health check, strict 401 auth, and .br/.gz static hosting" {
  with_test_server(skip_seed=false, (_app, base, _sent, _badges) => {
    // 1. Health check (public)
    let (hres, hdata) = @http.get("\{base}/api/health")
    assert_eq(hres.code, 200)
    let hobj = parse_obj(hdata.text())
    assert_eq(hobj.get("ok"), Some(Json::boolean(true)))

    // 2. Unauthenticated API must return 401
    let (u1, _) = @http.get("\{base}/api/me")
    assert_eq(u1.code, 401)
    let (u2, _) = @http.get(
      "\{base}/api/kudos",
      headers=bearer_headers("invalid_tok"),
    )
    assert_eq(u2.code, 401)

    // 3. Seeded data: 5 badges, 6 rewards, 6 kudos posts, 2 redemptions (1 pending, 1 fulfilled)
    let (bres, bdata) = @http.get(
      "\{base}/api/badges",
      headers=bearer_headers("dta_admin"),
    )
    assert_eq(bres.code, 200)
    assert_eq(
      @kudos_server.json_int(parse_obj(bdata.text()), "total", 0),
      5,
    )

    let (rres, rdata) = @http.get(
      "\{base}/api/rewards",
      headers=bearer_headers("dta_admin"),
    )
    assert_eq(rres.code, 200)
    assert_eq(
      @kudos_server.json_int(parse_obj(rdata.text()), "total", 0),
      6,
    )

    let (kres, kdata) = @http.get(
      "\{base}/api/kudos",
      headers=bearer_headers("dta_admin"),
    )
    assert_eq(kres.code, 200)
    assert_eq(
      @kudos_server.json_int(parse_obj(kdata.text()), "total", 0),
      6,
    )

    let (rdres, rddata) = @http.get(
      "\{base}/api/redemptions?scope=all",
      headers=bearer_headers("dta_admin"),
    )
    assert_eq(rdres.code, 200)
    let rdobj = parse_obj(rddata.text())
    assert_eq(@kudos_server.json_int(rdobj, "total", 0), 2)

    // 4. Static .br / .gz content negotiation + Vary: Accept-Encoding
    let br_hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    br_hdrs[@http.CaseInsensitiveString("Accept-Encoding")] = "gzip, deflate, br"
    let (s_br, d_br) = @http.get(
      "\{base}/apps/kudos/assets/app.js",
      headers=br_hdrs,
    )
    assert_eq(s_br.code, 200)
    assert_eq(s_br.headers.get("content-encoding"), Some("br"))
    assert_eq(s_br.headers.get("vary"), Some("Accept-Encoding"))
    assert_eq(d_br.text(), "BROTLI_KUDOS_PAYLOAD")

    let gz_hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    gz_hdrs[@http.CaseInsensitiveString("Accept-Encoding")] = "gzip"
    let (s_gz, d_gz) = @http.get(
      "\{base}/assets/app.js",
      headers=gz_hdrs,
    )
    assert_eq(s_gz.code, 200)
    assert_eq(s_gz.headers.get("content-encoding"), Some("gzip"))
    assert_eq(d_gz.text(), "GZIP_KUDOS_PAYLOAD")
  })
}

///|
async test "anti-fraud: self-kudos 400, multi-recipient allowance split, 409 ALLOWANCE_EXCEEDED, reactions +5 bonus & leaderboard" {
  with_test_server(skip_seed=false, monthly_allowance=100, wall_dialog_id=8801, (
    _app,
    base,
    sent,
    _badges,
  ) => {
    // 1. Self-kudos forbidden (HTTP 400 SELF_KUDOS_FORBIDDEN)
    let self_body =
      #|{"recipients":[{"userid":101,"nickname":"林知夏"}],"badgeId":"badge-customer-first","pointsEach":20,"message":"给自己点个赞"}
    let (r_self, d_self) = @http.post(
      "\{base}/api/kudos",
      @utf8.encode(self_body),
      headers=json_headers(token="dta_alice"),
    )
    assert_eq(r_self.code, 400)
    assert_eq(
      @kudos_server.json_str(parse_obj(d_self.text()), "code", ""),
      "SELF_KUDOS_FORBIDDEN",
    )

    // 2. Multi-recipient kudos: 30 pts x 2 colleagues = 60 pts deducted from Alice's 100 monthly allowance
    let multi_body =
      #|{"recipients":[{"userid":102,"nickname":"周明远"},{"userid":103,"nickname":"陈思琪"}],"badgeId":"badge-tech-mastery","pointsEach":30,"message":"昨晚通宵搞定了核心压测和内存优化","syncToWall":true}
    let (r_ok, d_ok) = @http.post(
      "\{base}/api/kudos",
      @utf8.encode(multi_body),
      headers=json_headers(token="dta_alice"),
    )
    assert_eq(r_ok.code, 201)
    let ok_obj = parse_obj(d_ok.text())
    let post_id = match ok_obj.get("post") {
      Some(Object(pm)) => @kudos_server.json_str(pm, "id", "")
      _ => ""
    }
    assert_true(post_id != "")
    match ok_obj.get("wallet") {
      Some(Object(wm)) => {
        assert_eq(@kudos_server.json_int(wm, "monthlyUsed", -1), 60)
        assert_eq(@kudos_server.json_int(wm, "monthlyRemaining", -1), 40)
      }
      _ => fail("expected wallet in response")
    }
    // Verify notifications sent to both recipients + group (-8801)
    assert_true(sent.length() >= 3)

    // 3. Exceed monthly allowance: 30 x 2 = 60 > remaining 40 -> HTTP 409 ALLOWANCE_EXCEEDED
    let (r_over, d_over) = @http.post(
      "\{base}/api/kudos",
      @utf8.encode(multi_body),
      headers=json_headers(token="dta_alice"),
    )
    assert_eq(r_over.code, 409)
    assert_eq(
      @kudos_server.json_str(parse_obj(d_over.text()), "code", ""),
      "ALLOWANCE_EXCEEDED",
    )

    // Verify Alice remaining is still 40 (atomic rollback)
    let (r_me, d_me) = @http.get(
      "\{base}/api/me",
      headers=bearer_headers("dta_alice"),
    )
    assert_eq(r_me.code, 200)
    match parse_obj(d_me.text()).get("wallet") {
      Some(Object(wm)) =>
        assert_eq(@kudos_server.json_int(wm, "monthlyRemaining", -1), 40)
      _ => fail("missing wallet")
    }

    // 4. Bob (recipient 102) tries to add +5 bonus to a post where he is a recipient -> HTTP 400 SELF_KUDOS_FORBIDDEN
    let (r_self_rx, d_self_rx) = @http.post(
      "\{base}/api/kudos/\{post_id}/reactions",
      @utf8.encode("{\"reactionType\":\"salute\",\"addBonus\":true}"),
      headers=json_headers(token="dta_bob"),
    )
    assert_eq(r_self_rx.code, 400)
    assert_eq(
      @kudos_server.json_str(parse_obj(d_self_rx.text()), "code", ""),
      "SELF_KUDOS_FORBIDDEN",
    )

    // 5. Admin (userid 1) adds +5 bonus reaction to the 2-recipient post -> deducts 10 from Admin, credits Bob +5 & Carol +5
    let (r_rx, d_rx) = @http.post(
      "\{base}/api/kudos/\{post_id}/reactions",
      @utf8.encode("{\"reactionType\":\"salute\",\"addBonus\":true}"),
      headers=json_headers(token="dta_admin"),
    )
    assert_eq(r_rx.code, 200)
    assert_eq(
      @kudos_server.json_int(parse_obj(d_rx.text()), "awardedBonus", 0),
      10,
    )

    // Bob should now have 30 + 5 = 35 earned points
    let (r_bob, d_bob) = @http.get(
      "\{base}/api/me",
      headers=bearer_headers("dta_bob"),
    )
    assert_eq(r_bob.code, 200)
    match parse_obj(d_bob.text()).get("wallet") {
      Some(Object(wm)) =>
        assert_eq(@kudos_server.json_int(wm, "earnedBalance", -1), 35)
      _ => fail("missing bob wallet")
    }

    // 6. Comment on the post
    let (r_cmt, _) = @http.post(
      "\{base}/api/kudos/\{post_id}/comments",
      @utf8.encode("{\"content\":\"太强了，向两位致敬！\"}"),
      headers=json_headers(token="dta_admin"),
    )
    assert_eq(r_cmt.code, 201)

    // 7. Leaderboard reflects recipients, givers & value distribution
    let (r_lb, d_lb) = @http.get(
      "\{base}/api/leaderboard?period=month",
      headers=bearer_headers("dta_alice"),
    )
    assert_eq(r_lb.code, 200)
    let lb_obj = parse_obj(d_lb.text())
    assert_true(@kudos_server.json_int(lb_obj, "totalPosts", 0) >= 7)
  })
}

///|
async test "welfare mall atomic redemption (409 INSUFFICIENT_POINTS / OUT_OF_STOCK), HR fulfill & cancel refund" {
  with_test_server(skip_seed=false, monthly_allowance=200, (
    _app,
    base,
    _sent,
    _badges,
  ) => {
    // Give Bob 100 earned points from Alice
    let (r_give, _) = @http.post(
      "\{base}/api/kudos",
      @utf8.encode(
        "{\"recipients\":[{\"userid\":102,\"nickname\":\"周明远\"}],\"badgeId\":\"badge-ownership\",\"pointsEach\":100,\"message\":\"核心交付稳如泰山\"}",
      ),
      headers=json_headers(token="dta_alice"),
    )
    assert_eq(r_give.code, 201)

    // 1. Bob has 100 pts; tries to redeem 200-pt reward -> HTTP 409 INSUFFICIENT_POINTS
    let (r_insuf, d_insuf) = @http.post(
      "\{base}/api/rewards/reward-half-day-leave/redeem",
      @utf8.encode("{\"quantity\":1,\"note\":\"下周五休半天\"}"),
      headers=json_headers(token="dta_bob"),
    )
    assert_eq(r_insuf.code, 409)
    assert_eq(
      @kudos_server.json_str(parse_obj(d_insuf.text()), "code", ""),
      "INSUFFICIENT_POINTS",
    )

    // 2. Admin creates a limited stock=1 reward costing 40 pts
    let (r_new, d_new) = @http.post(
      "\{base}/api/rewards",
      @utf8.encode(
        "{\"title\":\"限量定制咖啡杯\",\"description\":\"仅1个\",\"category\":\"swag\",\"icon\":\"coffee\",\"pointsCost\":40,\"stock\":1}",
      ),
      headers=json_headers(token="dta_admin"),
    )
    assert_eq(r_new.code, 201)
    let reward_id = match parse_obj(d_new.text()).get("reward") {
      Some(Object(rm)) => @kudos_server.json_str(rm, "id", "")
      _ => ""
    }
    assert_true(reward_id != "")

    // 3. Bob redeems 1 unit (40 pts) -> 201, balance 100 -> 60, stock 1 -> 0
    let (r_rd1, d_rd1) = @http.post(
      "\{base}/api/rewards/\{reward_id}/redeem",
      @utf8.encode("{\"quantity\":1,\"note\":\"前台自提\"}"),
      headers=json_headers(token="dta_bob"),
    )
    assert_eq(r_rd1.code, 201)
    let rd1_obj = parse_obj(d_rd1.text())
    let rd1_id = match rd1_obj.get("redemption") {
      Some(Object(rm)) => @kudos_server.json_str(rm, "id", "")
      _ => ""
    }
    match rd1_obj.get("wallet") {
      Some(Object(wm)) =>
        assert_eq(@kudos_server.json_int(wm, "earnedBalance", -1), 60)
      _ => fail("expected wallet")
    }

    // 4. Bob tries redeeming again when stock = 0 -> HTTP 409 OUT_OF_STOCK
    let (r_oos, d_oos) = @http.post(
      "\{base}/api/rewards/\{reward_id}/redeem",
      @utf8.encode("{\"quantity\":1}"),
      headers=json_headers(token="dta_bob"),
    )
    assert_eq(r_oos.code, 409)
    assert_eq(
      @kudos_server.json_str(parse_obj(d_oos.text()), "code", ""),
      "OUT_OF_STOCK",
    )

    // 5. Admin cancels/rejects redemption -> atomic refund +40 pts (60 -> 100) and stock 0 -> 1
    let (r_can, d_can) = @http.post(
      "\{base}/api/redemptions/\{rd1_id}/cancel",
      @utf8.encode("{\"reason\":\"颜色缺货，先退分\"}"),
      headers=json_headers(token="dta_admin"),
    )
    assert_eq(r_can.code, 200)
    match parse_obj(d_can.text()).get("redemption") {
      Some(Object(rm)) =>
        assert_eq(@kudos_server.json_str(rm, "status", ""), "cancelled")
      _ => fail("expected redemption")
    }

    // Verify Bob's earnedBalance restored to 100
    let (r_bob2, d_bob2) = @http.get(
      "\{base}/api/me",
      headers=bearer_headers("dta_bob"),
    )
    assert_eq(r_bob2.code, 200)
    match parse_obj(d_bob2.text()).get("wallet") {
      Some(Object(wm)) =>
        assert_eq(@kudos_server.json_int(wm, "earnedBalance", -1), 100)
      _ => fail("expected bob wallet")
    }

    // 6. Now stock is restored to 1! Bob redeems again and Admin fulfills with voucher code
    let (r_rd2, d_rd2) = @http.post(
      "\{base}/api/rewards/\{reward_id}/redeem",
      @utf8.encode("{\"quantity\":1,\"note\":\"换白色款\"}"),
      headers=json_headers(token="dta_bob"),
    )
    assert_eq(r_rd2.code, 201)
    let rd2_id = match parse_obj(d_rd2.text()).get("redemption") {
      Some(Object(rm)) => @kudos_server.json_str(rm, "id", "")
      _ => ""
    }

    // Non-admin cannot fulfill
    let (r_forb, _) = @http.post(
      "\{base}/api/redemptions/\{rd2_id}/fulfill",
      @utf8.encode("{\"voucherCode\":\"HACK\"}"),
      headers=json_headers(token="dta_bob"),
    )
    assert_eq(r_forb.code, 403)

    // Admin fulfills
    let (r_ful, d_ful) = @http.post(
      "\{base}/api/redemptions/\{rd2_id}/fulfill",
      @utf8.encode("{\"voucherCode\":\"CUP-2026-01\",\"adminNote\":\"已放前台\"}"),
      headers=json_headers(token="dta_admin"),
    )
    assert_eq(r_ful.code, 200)
    match parse_obj(d_ful.text()).get("redemption") {
      Some(Object(rm)) => {
        assert_eq(@kudos_server.json_str(rm, "status", ""), "fulfilled")
        assert_eq(@kudos_server.json_str(rm, "voucherCode", ""), "CUP-2026-01")
      }
      _ => fail("expected fulfilled redemption")
    }
  })
}

///|
async test "reward image XSS rejection and 60s one-time short links for images & excel exports" {
  with_test_server(skip_seed=false, (_app, base, _sent, _badges) => {
    let boundary = "----KudosTestBoundary99"

    // 1. Reject SVG XSS payload upload
    let svg_body = build_multipart_body(
      boundary,
      [],
      file_part=(
        "file",
        "evil.svg",
        "image/svg+xml",
        @utf8.encode("<svg onload=alert(1)></svg>"),
      ),
    )
    let (r_svg, _) = @http.post(
      "\{base}/api/rewards/reward-coffee-voucher/image",
      svg_body,
      headers=multipart_headers(boundary, token="dta_admin"),
    )
    assert_eq(r_svg.code, 400)

    // 2. Accept valid PNG signature image & serve via 60s one-time short link
    let png_bytes = Bytes::from_array([
      b'\x89', b'\x50', b'\x4e', b'\x47', b'\x0d', b'\x0a', b'\x1a', b'\x0a',
      b'\x00', b'\x00', b'\x00', b'\x0d', b'\x49', b'\x48', b'\x44', b'\x52',
    ])
    let png_body = build_multipart_body(
      boundary,
      [],
      file_part=("file", "coffee.png", "image/png", png_bytes),
    )
    let (r_png, d_png) = @http.post(
      "\{base}/api/rewards/reward-coffee-voucher/image",
      png_body,
      headers=multipart_headers(boundary, token="dta_admin"),
    )
    assert_eq(r_png.code, 200)
    let img_url = @kudos_server.json_str(parse_obj(d_png.text()), "imageUrl", "")
    assert_true(img_url.has_prefix("/apps/kudos/api/downloads/"))

    // First fetch consumes the one-time short link -> 200
    let (dl1, dl1_data) = @http.get("\{base}\{img_url}")
    assert_eq(dl1.code, 200)
    assert_eq(dl1_data.binary().length(), png_bytes.length())
    // Second fetch on the same one-time short link -> 404
    let (dl2, _) = @http.get("\{base}\{img_url}")
    assert_eq(dl2.code, 404)

    // 3. Export Excel 60s one-time short link
    let b64_payload = @plugin_kit.base64_encode(@utf8.encode("PK\u0003\u0004MOCK_XLSX"))
    let exp_json = "{\"filename\":\"kudos-report.xlsx\",\"contentBase64\":\"\{b64_payload}\"}"
    let (r_exp, d_exp) = @http.post(
      "\{base}/api/exports",
      @utf8.encode(exp_json),
      headers=json_headers(token="dta_admin"),
    )
    assert_eq(r_exp.code, 201)
    let exp_url = @kudos_server.json_str(parse_obj(d_exp.text()), "url", "")
    assert_true(exp_url.has_prefix("/apps/kudos/api/downloads/"))

    let (e1, _) = @http.get("\{base}\{exp_url}")
    assert_eq(e1.code, 200)
    let (e2, _) = @http.get("\{base}\{exp_url}")
    assert_eq(e2.code, 404)
  })
}
