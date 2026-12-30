///|
/// Comprehensive unit & HTTP integration tests for Roadmap & Feedback MoonBit Native backend.

///|
async fn with_test_server(
  skip_seed~ : Bool = true,
  f : async (@roadmap_server.AppState, String) -> Unit,
) -> Unit {
  let suffix = @plugin_kit.random_hex(6)
  let base_dir = "/tmp/roadmap-test-\{suffix}"
  let static_dir = "\{base_dir}/public"
  @fs.mkdir(
    "\{static_dir}/assets",
    permission=0o755,
    recursive=true,
    allow_exist=true,
  )
  @fs.write_file(
    "\{static_dir}/index.html",
    b"<!doctype html><html><body>ROADMAP_SPA</body></html>",
  )
  @fs.write_file(
    "\{static_dir}/assets/app.js",
    b"console.log('roadmap-plain');",
  )
  @fs.write_file(
    "\{static_dir}/assets/app.js.br",
    b"BR_PRECOMPRESSED_ROADMAP",
  )
  // Real minimal valid gzip payload for "GZ_OK"
  @fs.write_file(
    "\{static_dir}/assets/app.js.gz",
    b"\x1f\x8b\x08\x00\x00\x00\x00\x00\x00\x03\x73\x8f\x8a\xf7\xf7\x06\x00\xdd\x3e\x4e\x79\x05\x00\x00\x00",
  )

  let config : @roadmap_server.AppConfig = {
    db_path: "\{base_dir}/roadmap.db",
    static_dir,
    dootask_server: "http://127.0.0.1:9",
    app_id: "roadmap",
    app_secret: "",
    admin_user_ids: [1],
    default_portal_title: "主产品工作台",
    skip_seed,
    version: "0.1.0-test",
    dev_bypass_auth: false,
  }

  let app = @roadmap_server.AppState::init(config)
  app.set_auth_hook(
    Some(fn(tok) {
      match tok {
        "admin-tok" =>
          Some({
            userid: 1,
            nickname: "产品管理员",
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
        "other-tok" =>
          Some({
            userid: 20,
            nickname: "李测试",
            email: "other@test.local",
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
    }
    None => client.request(meth, path, extra_headers=headers)
  }
  let res = client.end_request()
  let text = client.read_all().text()
  (res, text)
}

///|
async fn http_req_bytes(
  base_url : String,
  meth : @http.RequestMethod,
  path : String,
  headers~ : Map[@http.CaseInsensitiveString, String] = Map([]),
) -> (@http.Response, Bytes) {
  let client = @http.Client(base_url)
  defer client.close()
  client.request(meth, path, extra_headers=headers)
  let res = client.end_request()
  let bin = client.read_all().binary()
  (res, bin)
}

///|
fn parse_obj(raw : String) -> Map[String, Json] raise {
  let parsed = @json.parse(raw)
  match parsed {
    Object(m) => m
    _ => fail("expected JSON object, got: \{raw}")
  }
}

///|
test "sanitize_slug, validators, and RICE calculation work correctly" {
  assert_eq(
    @roadmap_server.sanitize_slug("My Product Roadmap!!"),
    "my-product-roadmap",
  )
  assert_eq(@roadmap_server.sanitize_slug("   "), "public")
  assert_eq(@roadmap_server.normalize_status("IN_PROGRESS"), "in_progress")
  assert_eq(@roadmap_server.normalize_status("invalid"), "under_review")
  assert_eq(@roadmap_server.normalize_category("UX"), "ux")
  assert_eq(@roadmap_server.normalize_priority("URGENT"), "urgent")
  assert_eq(@roadmap_server.normalize_customer_tier("STRATEGIC"), "strategic")
  assert_eq(@roadmap_server.normalize_customer_tier("unknown"), "standard")
  assert_eq(@roadmap_server.normalize_accent_color("#2f7ae5"), "#2F7AE5")
  assert_eq(@roadmap_server.normalize_accent_color("not-a-color"), "#2E9E7F")
  // RICE = (200 * 4 * 0.8) / 2.0 = 320.0
  assert_eq(@roadmap_server.compute_rice_score(200, 4, 80, 2.0), 320.0)
  // Clamping: effort < 0.5 clamps to 0.5; impact > 5 clamps to 5; confidence > 100 clamps to 100
  assert_eq(@roadmap_server.compute_rice_score(50, 9, 150, 0.1), 500.0)
  assert_eq(@roadmap_server.is_valid_email_lite("user@example.com"), true)
  assert_eq(@roadmap_server.is_valid_email_lite("bad-email"), false)
}

///|
async test "seed data initializes two demo spaces when skip_seed is false and skips when true" {
  with_test_server(skip_seed=false, async fn(_app, base_url) {
    let (b_res, b_text) = http_req(
      base_url,
      @http.Get,
      "/api/boards",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(b_res.code, 200)
    match parse_obj(b_text).get("boards") {
      Some(Array(arr)) => assert_eq(arr.length(), 2)
      _ => fail("expected 2 seeded spaces")
    }

    let (res, text) = http_req(
      base_url,
      @http.Get,
      "/api/items",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(res.code, 200)
    match parse_obj(text).get("items") {
      Some(Array(arr)) => assert_eq(arr.length(), 11)
      _ => fail("expected 11 seeded items across 2 spaces")
    }

    // Verify space isolation on public portals
    let (p1_res, p1_text) = http_req(
      base_url,
      @http.Get,
      "/api/public/portal/public",
    )
    assert_eq(p1_res.code, 200)
    match parse_obj(p1_text).get("items") {
      Some(Array(arr)) => assert_eq(arr.length(), 8)
      _ => fail("expected 8 items in default public space")
    }

    let (p2_res, p2_text) = http_req(
      base_url,
      @http.Get,
      "/api/public/portal/open-api",
    )
    assert_eq(p2_res.code, 200)
    match parse_obj(p2_text).get("items") {
      Some(Array(arr)) => assert_eq(arr.length(), 3)
      _ => fail("expected 3 items in open-api public space")
    }
  })

  with_test_server(skip_seed=true, async fn(_app, base_url) {
    let (res, text) = http_req(
      base_url,
      @http.Get,
      "/api/items",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(res.code, 200)
    match parse_obj(text).get("items") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => fail("expected 0 items when skip_seed=true")
    }
  })
}

///|
async test "full feedback lifecycle: auth, anti-duplicate voting, shipped notification, merge, and public sanitization" {
  with_test_server(skip_seed=true, async fn(app, base_url) {
    let notified_users : Array[Int32] = []
    app.set_notify_hook(
      Some(fn(uid, _text) {
        notified_users.push(uid)
        true
      }),
    )

    // 1. Health check works without auth
    let (h_res, h_text) = http_req(base_url, @http.Get, "/api/health")
    assert_eq(h_res.code, 200)
    assert_eq(@roadmap_server.json_bool(parse_obj(h_text), "ok", false), true)

    // 2. Internal API without token returns 401
    let (unauth_res, _) = http_req(base_url, @http.Get, "/api/me")
    assert_eq(unauth_res.code, 401)

    // 3. Member creates an internal feedback item with customer tier
    let create_payload = Json::object(
      Map([
        ("title", Json::string("支持全局快捷键提交需求")),
        ("description", Json::string("按下 N 键可以快速唤起新建需求抽屉")),
        ("category", Json::string("ux")),
        ("priority", Json::string("high")),
        ("customerTier", Json::string("strategic")),
        ("customerName", Json::string("星辰科技")),
        ("tags", Json::array([Json::string("快捷键")])),
      ]),
    ).stringify()
    let (c_res, c_text) = http_req(
      base_url,
      @http.Post,
      "/api/items",
      headers=auth_headers("member-tok"),
      body=Some(create_payload),
    )
    assert_eq(c_res.code, 201)
    let item_id = match parse_obj(c_text).get("item") {
      Some(Object(m)) => {
        assert_eq(@roadmap_server.json_int(m, "voteCount", 0), 1)
        assert_eq(@roadmap_server.json_bool(m, "votedByMe", false), true)
        assert_eq(@roadmap_server.json_str(m, "customerTier", ""), "strategic")
        assert_eq(@roadmap_server.json_str(m, "customerName", ""), "星辰科技")
        @roadmap_server.json_str(m, "id", "")
      }
      _ => fail("expected created item")
    }

    // 4. Member tries to change status -> 403 Forbidden
    let (forbid_res, _) = http_req(
      base_url,
      @http.Put,
      "/api/items/\{item_id}",
      headers=auth_headers("member-tok"),
      body=Some("{\"status\":\"planned\"}"),
    )
    assert_eq(forbid_res.code, 403)

    // 5. Anti-duplicate vote toggling by admin and guest
    let (v1_res, v1_text) = http_req(
      base_url,
      @http.Post,
      "/api/items/\{item_id}/vote",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(v1_res.code, 200)
    assert_eq(@roadmap_server.json_int(parse_obj(v1_text), "voteCount", 0), 2)

    let (v2_res, v2_text) = http_req(
      base_url,
      @http.Post,
      "/api/items/\{item_id}/vote",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(v2_res.code, 200)
    assert_eq(@roadmap_server.json_int(parse_obj(v2_text), "voteCount", 0), 1)

    let (gv1_res, gv1_text) = http_req(
      base_url,
      @http.Post,
      "/api/public/items/\{item_id}/vote",
      body=Some("{\"visitorId\":\"visitor-abc-123\",\"guestName\":\"客户甲\"}"),
    )
    assert_eq(gv1_res.code, 200)
    assert_eq(@roadmap_server.json_int(parse_obj(gv1_text), "voteCount", 0), 2)

    let (gv2_res, gv2_text) = http_req(
      base_url,
      @http.Post,
      "/api/public/items/\{item_id}/vote",
      body=Some("{\"visitorId\":\"visitor-abc-123\",\"guestName\":\"客户甲\"}"),
    )
    assert_eq(gv2_res.code, 200)
    assert_eq(@roadmap_server.json_int(parse_obj(gv2_text), "voteCount", 0), 1)

    // 6. Public endpoint strips internal notes, reporterEmail, and customerName
    let (cm1_res, _) = http_req(
      base_url,
      @http.Post,
      "/api/items/\{item_id}/comments",
      headers=auth_headers("admin-tok"),
      body=Some("{\"body\":\"官方公开回复：下周排期\",\"isOfficial\":true,\"isInternalNote\":false}"),
    )
    assert_eq(cm1_res.code, 201)

    let (cm2_res, _) = http_req(
      base_url,
      @http.Post,
      "/api/items/\{item_id}/comments",
      headers=auth_headers("admin-tok"),
      body=Some("{\"body\":\"内部评估：需协调前端架构师\",\"isOfficial\":true,\"isInternalNote\":true}"),
    )
    assert_eq(cm2_res.code, 201)

    let (pub_item_res, pub_item_text) = http_req(
      base_url,
      @http.Get,
      "/api/public/items/\{item_id}",
    )
    assert_eq(pub_item_res.code, 200)
    let pub_item_obj = parse_obj(pub_item_text)
    match pub_item_obj.get("comments") {
      Some(Array(arr)) => assert_eq(arr.length(), 1)
      _ => fail("expected only 1 public comment")
    }
    match pub_item_obj.get("item") {
      Some(Object(m)) => {
        assert_eq(m.get("reporterEmail") is None, true)
        assert_eq(m.get("customerName") is None, true)
      }
      _ => fail("expected sanitized public item")
    }

    // 7. Admin transitions item to shipped -> triggers notification to internal reporter (userid=10)
    let (ship_res, ship_text) = http_req(
      base_url,
      @http.Put,
      "/api/items/\{item_id}",
      headers=auth_headers("admin-tok"),
      body=Some("{\"status\":\"shipped\",\"milestone\":\"v2.4.0\",\"officialResponse\":\"已正式上线\"}"),
    )
    assert_eq(ship_res.code, 200)
    assert_eq(@roadmap_server.json_bool(parse_obj(ship_text), "notified", false), true)
    assert_eq(notified_users.length(), 1)
    assert_eq(notified_users[0], 10)

    // 8. Guest submits duplicate item, admin merges into primary item
    let (g_create_res, g_create_text) = http_req(
      base_url,
      @http.Post,
      "/api/public/items",
      body=Some("{\"title\":\"想要快捷键提需求\",\"category\":\"ux\",\"guestName\":\"访客乙\",\"visitorId\":\"visitor-dup-999\"}"),
    )
    assert_eq(g_create_res.code, 201)
    let dup_id = match parse_obj(g_create_text).get("item") {
      Some(Object(m)) => @roadmap_server.json_str(m, "id", "")
      _ => fail("expected guest item")
    }

    let (m_res, m_text) = http_req(
      base_url,
      @http.Post,
      "/api/items/\{dup_id}/merge",
      headers=auth_headers("admin-tok"),
      body=Some("{\"targetId\":\"\{item_id}\"}"),
    )
    assert_eq(m_res.code, 200)
    match parse_obj(m_text).get("targetItem") {
      Some(Object(m)) => assert_eq(@roadmap_server.json_int(m, "voteCount", 0), 2)
      _ => fail("expected target item with transferred voteCount=2")
    }
  })
}

///|
async test "multi-space isolation, RICE sorting, similar dedupe, group push, subscriptions, and CSV export" {
  with_test_server(skip_seed=true, async fn(app, base_url) {
    let group_pushes : Array[(Int32, String)] = []
    app.set_group_notify_hook(
      Some(fn(dialog_id, text) {
        group_pushes.push((dialog_id, text))
        true
      }),
    )
    let user_notifies : Array[(Int32, String)] = []
    app.set_notify_hook(
      Some(fn(uid, text) {
        user_notifies.push((uid, text))
        true
      }),
    )

    // 1. Create a second space with bound product notification group (dialog 888)
    let (nb_res, nb_text) = http_req(
      base_url,
      @http.Post,
      "/api/boards",
      headers=auth_headers("admin-tok"),
      body=Some("{\"name\":\"开放平台\",\"slug\":\"open-api\",\"description\":\"API 与生态\",\"welcomeMessage\":\"欢迎开发者反馈\",\"accentColor\":\"#2F7AE5\",\"notifyDialogId\":888,\"notifyDialogName\":\"开放平台产品群\"}"),
    )
    assert_eq(nb_res.code, 201)
    let api_board_id = match parse_obj(nb_text).get("board") {
      Some(Object(m)) => {
        assert_eq(@roadmap_server.json_str(m, "slug", ""), "open-api")
        assert_eq(@roadmap_server.json_int(m, "notifyDialogId", 0), 888)
        @roadmap_server.json_str(m, "id", "")
      }
      _ => fail("expected created board")
    }

    // Duplicate slug is rejected
    let (dup_b_res, _) = http_req(
      base_url,
      @http.Post,
      "/api/boards",
      headers=auth_headers("admin-tok"),
      body=Some("{\"name\":\"冲突空间\",\"slug\":\"open-api\"}"),
    )
    assert_eq(dup_b_res.code, 400)

    // 2. Create two items in open-api with different RICE scores and one in default board
    let (i1_res, i1_text) = http_req(
      base_url,
      @http.Post,
      "/api/items",
      headers=auth_headers("admin-tok"),
      body=Some("{\"boardId\":\"\{api_board_id}\",\"title\":\"Webhook 事件签名校验与失败重放\",\"category\":\"integration\",\"reach\":400,\"impact\":5,\"confidence\":90,\"effort\":2.0,\"urgency\":5,\"customerTier\":\"strategic\",\"customerName\":\"云帆金融\"}"),
    )
    assert_eq(i1_res.code, 201)
    let item1_id = match parse_obj(i1_text).get("item") {
      Some(Object(m)) => {
        // RICE = 400 * 5 * 0.9 / 2.0 = 900.0
        assert_eq(@roadmap_server.json_double(m, "riceScore", 0.0), 900.0)
        @roadmap_server.json_str(m, "id", "")
      }
      _ => fail("expected item1")
    }

    let (i2_res, _) = http_req(
      base_url,
      @http.Post,
      "/api/items",
      headers=auth_headers("admin-tok"),
      body=Some("{\"boardId\":\"\{api_board_id}\",\"title\":\"SDK 文档示例补充\",\"category\":\"improvement\",\"reach\":50,\"impact\":2,\"confidence\":80,\"effort\":2.0,\"urgency\":2}"),
    )
    assert_eq(i2_res.code, 201)

    let (i3_res, _) = http_req(
      base_url,
      @http.Post,
      "/api/items",
      headers=auth_headers("admin-tok"),
      body=Some("{\"title\":\"主工作台首页快捷键导航\",\"category\":\"ux\",\"reach\":100,\"impact\":3,\"confidence\":80,\"effort\":1.0,\"urgency\":3}"),
    )
    assert_eq(i3_res.code, 201)

    // 3. Verify space filtering + RICE sorting
    let (list_res, list_text) = http_req(
      base_url,
      @http.Get,
      "/api/items?boardId=\{api_board_id}&sort=rice",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(list_res.code, 200)
    match parse_obj(list_text).get("items") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 2)
        match arr[0] {
          Object(first) =>
            assert_eq(@roadmap_server.json_str(first, "id", ""), item1_id)
          _ => fail("expected first item to be highest RICE")
        }
      }
      _ => fail("expected 2 items in open-api")
    }

    // 4. Verify real-time similar feedback endpoint on /api/public/boards/:slug/similar
    let (sim_res, sim_text) = http_req(
      base_url,
      @http.Get,
      "/api/public/boards/open-api/similar?q=%E7%AD%BE%E5%90%8D%E6%A0%A1%E9%AA%8CWebhook",
    )
    assert_eq(sim_res.code, 200)
    match parse_obj(sim_text).get("items") {
      Some(Array(arr)) => {
        assert_true(arr.length() >= 1)
        match arr[0] {
          Object(m) =>
            assert_eq(@roadmap_server.json_str(m, "id", ""), item1_id)
          _ => fail("expected Webhook item matched")
        }
      }
      _ => fail("expected similar items array")
    }

    // 5. External guest submits feedback to open-api -> auto pushes to group 888 & writes notification_log
    let (pub_c_res, pub_c_text) = http_req(
      base_url,
      @http.Post,
      "/api/public/portal/open-api/items",
      body=Some("{\"title\":\"开放接口支持批量查询\",\"description\":\"减少轮询请求次数\",\"category\":\"integration\",\"guestName\":\"开发者老王\"}"),
    )
    assert_eq(pub_c_res.code, 201)
    assert_eq(@roadmap_server.json_bool(parse_obj(pub_c_text), "groupNotified", false), true)
    assert_eq(group_pushes.length(), 1)
    assert_eq(group_pushes[0].0, 888)
    assert_true(group_pushes[0].1.contains("开放接口支持批量查询"))

    // 6. Subscriptions (internal member + external guest email) + status transition notification logs
    let (sub_m_res, sub_m_text) = http_req(
      base_url,
      @http.Post,
      "/api/items/\{item1_id}/subscribe",
      headers=auth_headers("other-tok"),
      body=Some("{\"action\":\"subscribe\"}"),
    )
    assert_eq(sub_m_res.code, 200)
    assert_eq(@roadmap_server.json_bool(parse_obj(sub_m_text), "subscribed", false), true)
    assert_eq(@roadmap_server.json_int(parse_obj(sub_m_text), "subscriberCount", 0), 1)

    let (sub_g_res, sub_g_text) = http_req(
      base_url,
      @http.Post,
      "/api/public/items/\{item1_id}/subscribe",
      body=Some("{\"email\":\"client@corp.example\",\"name\":\"陈总监\",\"action\":\"subscribe\"}"),
    )
    assert_eq(sub_g_res.code, 200)
    assert_eq(@roadmap_server.json_int(parse_obj(sub_g_text), "subscriberCount", 0), 2)

    // Transition item1 status -> triggers internal bot notify for userid=20 and email_queue log for guest
    let (upd_res, upd_text) = http_req(
      base_url,
      @http.Put,
      "/api/items/\{item1_id}",
      headers=auth_headers("admin-tok"),
      body=Some("{\"status\":\"in_progress\",\"milestone\":\"v1.3.0\"}"),
    )
    assert_eq(upd_res.code, 200)
    assert_eq(@roadmap_server.json_int(parse_obj(upd_text), "notifiedCount", 0), 2)
    assert_eq(user_notifies.length(), 1)
    assert_eq(user_notifies[0].0, 20)

    // Verify notification logs visible on GET /api/items/:id
    let (det_res, det_text) = http_req(
      base_url,
      @http.Get,
      "/api/items/\{item1_id}",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(det_res.code, 200)
    match parse_obj(det_text).get("notificationLogs") {
      Some(Array(logs)) => assert_eq(logs.length(), 2)
      _ => fail("expected 2 notification logs")
    }

    // 7. CSV Export with UTF-8 BOM & space/filter scoping
    let (csv_res, csv_bytes) = http_req_bytes(
      base_url,
      @http.Get,
      "/api/items/export?boardId=\{api_board_id}&customerTier=strategic",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(csv_res.code, 200)
    assert_true(csv_bytes.length() >= 3)
    // Check UTF-8 BOM: 0xEF 0xBB 0xBF
    assert_eq(csv_bytes[0], b'\xef')
    assert_eq(csv_bytes[1], b'\xbb')
    assert_eq(csv_bytes[2], b'\xbf')
    let csv_str = @utf8.decode(csv_bytes)
    assert_true(csv_str.contains("编号,空间,标题,状态"))
    assert_true(csv_str.contains("Webhook 事件签名校验与失败重放"))
    assert_true(csv_str.contains("900"))
    assert_true(csv_str.contains("战略大客户"))
    assert_true(!csv_str.contains("SDK 文档示例补充"))

    // 8. Archive open-api board and verify default board cannot be archived as last active board
    let (arch_res, _) = http_req(
      base_url,
      @http.Post,
      "/api/boards/\{api_board_id}/archive",
      headers=auth_headers("admin-tok"),
      body=Some("{\"archived\":true}"),
    )
    assert_eq(arch_res.code, 200)

    let (last_arch_res, _) = http_req(
      base_url,
      @http.Post,
      "/api/boards/board-default/archive",
      headers=auth_headers("admin-tok"),
      body=Some("{\"archived\":true}"),
    )
    assert_eq(last_arch_res.code, 400)
  })
}

///|
async test "idempotent SQLite migration upgrades legacy 0.1.0 database with zero data loss" {
  let suffix = @plugin_kit.random_hex(6)
  let db_path = "/tmp/roadmap-migrate-\{suffix}.db"
  // Create a raw legacy 0.1.0 schema without new columns or tables
  let legacy_conn = @sqlite3.Connection::open(db_path)
  let legacy_sql =
    #|CREATE TABLE boards (
    #|  id TEXT PRIMARY KEY,
    #|  slug TEXT NOT NULL UNIQUE,
    #|  name TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  is_public INTEGER NOT NULL DEFAULT 1,
    #|  allow_public_submit INTEGER NOT NULL DEFAULT 1,
    #|  allow_public_vote INTEGER NOT NULL DEFAULT 1,
    #|  allow_public_comment INTEGER NOT NULL DEFAULT 1,
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|CREATE TABLE feedback_items (
    #|  id TEXT PRIMARY KEY,
    #|  board_id TEXT NOT NULL,
    #|  code TEXT NOT NULL,
    #|  title TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  category TEXT NOT NULL DEFAULT 'feature',
    #|  tags_json TEXT NOT NULL DEFAULT '[]',
    #|  priority TEXT NOT NULL DEFAULT 'medium',
    #|  status TEXT NOT NULL DEFAULT 'under_review',
    #|  milestone TEXT NOT NULL DEFAULT '',
    #|  owner_userid INTEGER NOT NULL DEFAULT 0,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  owner_avatar TEXT NOT NULL DEFAULT '',
    #|  reporter_type TEXT NOT NULL DEFAULT 'internal',
    #|  reporter_userid INTEGER NOT NULL DEFAULT 0,
    #|  reporter_name TEXT NOT NULL DEFAULT '',
    #|  reporter_email TEXT NOT NULL DEFAULT '',
    #|  reporter_avatar TEXT NOT NULL DEFAULT '',
    #|  vote_count INTEGER NOT NULL DEFAULT 0,
    #|  comment_count INTEGER NOT NULL DEFAULT 0,
    #|  merged_into_id TEXT NOT NULL DEFAULT '',
    #|  linked_task_id INTEGER NOT NULL DEFAULT 0,
    #|  linked_project_id INTEGER NOT NULL DEFAULT 0,
    #|  pinned INTEGER NOT NULL DEFAULT 0,
    #|  official_response TEXT NOT NULL DEFAULT '',
    #|  shipped_at INTEGER NOT NULL DEFAULT 0,
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|INSERT INTO boards VALUES ('board-default', 'public', '历史看板', '老数据描述', 1, 1, 1, 1, 1000, 1000);
    #|INSERT INTO feedback_items VALUES ('item-old-1', 'board-default', 'RM-001', '历史保留需求', '不能丢失', 'feature', '[]', 'high', 'planned', 'v1.0', 0, '', '', 'internal', 1, '老用户', '', '', 9, 0, '', 0, 0, 0, '', 0, 1000, 1000);
  let mut rem : StringView = legacy_sql[:]
  while true {
    match legacy_conn.prepare_next(rem) {
      None => break
      Some((stmt, rest)) => {
        while stmt.step() {
          ()
        }
        stmt.finalize()
        rem = rest
      }
    }
  }
  legacy_conn.close()

  // Open via Store::open (1st migration pass)
  let store1 = @roadmap_server.Store::open(db_path, skip_seed=false)
  let boards1 = store1.list_boards(include_archived=false)
  assert_eq(boards1.length(), 2)
  assert_eq(boards1[0].name, "历史看板")
  let old_item = match store1.get_item("item-old-1") {
    Some(it) => it
    None => fail("legacy item lost during migration!")
  }
  assert_eq(old_item.title, "历史保留需求")
  assert_eq(old_item.vote_count, 9)
  assert_true(old_item.rice_score > 0.0)
  store1.close()

  // Open again (2nd pass — verifies strict idempotency)
  let store2 = @roadmap_server.Store::open(db_path, skip_seed=false)
  let boards2 = store2.list_boards(include_archived=false)
  assert_eq(boards2.length(), 2)
  let old_item2 = match store2.get_item("item-old-1") {
    Some(it) => it
    None => fail("legacy item lost on second open!")
  }
  assert_eq(old_item2.title, "历史保留需求")
  store2.close()
}

///|
async test "static SPA serving negotiates br/gz and supports /p/:slug fallback" {
  with_test_server(skip_seed=true, async fn(_app, base_url) {
    let id_h : Map[@http.CaseInsensitiveString, String] = Map([])
    id_h["Accept-Encoding"] = "identity"
    let (p_res, p_text) = http_req(
      base_url,
      @http.Get,
      "/assets/app.js",
      headers=id_h,
    )
    assert_eq(p_res.code, 200)
    assert_eq(p_text, "console.log('roadmap-plain');")

    let br_h : Map[@http.CaseInsensitiveString, String] = Map([])
    br_h["Accept-Encoding"] = "br, gzip"
    let (br_res, br_text) = http_req(
      base_url,
      @http.Get,
      "/assets/app.js",
      headers=br_h,
    )
    assert_eq(br_res.code, 200)
    assert_eq(br_text, "BR_PRECOMPRESSED_ROADMAP")

    let gz_client = @http.Client(base_url)
    defer gz_client.close()
    let gz_h : Map[@http.CaseInsensitiveString, String] = Map([])
    gz_h["Accept-Encoding"] = "gzip"
    gz_client.request(@http.Get, "/assets/app.js", extra_headers=gz_h)
    let gz_res = gz_client.end_request()
    let gz_bytes = gz_client.read_all().binary()
    assert_eq(gz_res.code, 200)
    assert_eq(gz_res.headers.get("content-encoding"), Some("gzip"))
    assert_true(gz_bytes.length() > 0)

    let (spa_res, spa_text) = http_req(base_url, @http.Get, "/p/open-api")
    assert_eq(spa_res.code, 200)
    assert_true(spa_text.contains("ROADMAP_SPA"))

    let (miss_res, _) = http_req(base_url, @http.Get, "/assets/missing.js")
    assert_eq(miss_res.code, 404)
  })
}

///|
fn assert_valid_roadmap_search_entry(entry : Json) -> Unit raise {
  match entry {
    Object(m) => {
      assert_true(@roadmap_server.json_str(m, "id", "") != "")
      assert_true(@roadmap_server.json_str(m, "title", "") != "")
      assert_true(m.get("desc") is Some(String(_)))
      assert_true(m.get("activity") is Some(String(_)))
      assert_true(m.get("icon") is Some(String(_)))
      match m.get("tags") {
        Some(Array(tags)) => {
          assert_true(tags.length() <= 3)
          for t in tags {
            match t {
              Object(tm) => {
                assert_true(@roadmap_server.json_str(tm, "name", "") != "")
                let tone = @roadmap_server.json_str(tm, "tone", "")
                assert_true(
                  tone == "success" ||
                  tone == "danger" ||
                  tone == "warning" ||
                  tone == "info" ||
                  tone == "muted",
                )
              }
              _ => fail("tag must be object")
            }
          }
        }
        _ => fail("tags must be array")
      }
      match m.get("open") {
        Some(Object(om)) => {
          assert_eq(@roadmap_server.json_str(om, "key", ""), "home")
          match om.get("query") {
            Some(Object(qm)) =>
              for _, v in qm {
                match v {
                  String(_) | Number(_) | True | False => ()
                  _ => fail("open.query values must be flat primitives")
                }
              }
            _ => fail("open.query must be object")
          }
        }
        _ => fail("open must be object")
      }
    }
    _ => fail("entry must be object")
  }
}

///|
async test "GET /api/unified-search: auth, items + changelogs, visibility, pagination, i18n, contract" {
  with_test_server(skip_seed=true, async fn(app, base_url) {
    // 1. Unauthenticated -> 401
    let (unauth_res, _) = http_req(
      base_url,
      @http.Get,
      "/api/unified-search?term=Webhook",
    )
    assert_eq(unauth_res.code, 401)

    let board = app.store.get_default_board()
    let (c1_res, c1_txt) = http_req(
      base_url,
      @http.Post,
      "/api/items",
      headers=auth_headers("admin-tok"),
      body=Some(
        "{\"boardId\":\"\{board.id}\",\"title\":\"Webhook 事件推送支持\",\"description\":\"支持订阅状态变更 Webhook 回调\",\"category\":\"integration\",\"tags\":[\"webhook\",\"api\"],\"priority\":\"high\",\"status\":\"planned\",\"milestone\":\"Q2\",\"customerTier\":\"enterprise\",\"customerName\":\"星辰科技\"}",
      ),
    )
    assert_eq(c1_res.code, 201)
    let item1_id = match (@json.parse(c1_txt) catch { _ => abort("json") }) {
      Object(m) =>
        match m.get("item") {
          Some(Object(im)) => @roadmap_server.json_str(im, "id", "")
          _ => abort("item")
        }
      _ => abort("obj")
    }
    let (c2_res, c2_txt) = http_req(
      base_url,
      @http.Post,
      "/api/items",
      headers=auth_headers("admin-tok"),
      body=Some(
        "{\"boardId\":\"\{board.id}\",\"title\":\"Webhook 签名校验增强\",\"description\":\"支持 HMAC-SHA256 验签\",\"category\":\"feature\",\"tags\":[\"security\"],\"priority\":\"urgent\",\"status\":\"under_review\"}",
      ),
    )
    assert_eq(c2_res.code, 201)
    let item2_id = match (@json.parse(c2_txt) catch { _ => abort("json") }) {
      Object(m) =>
        match m.get("item") {
          Some(Object(im)) => @roadmap_server.json_str(im, "id", "")
          _ => abort("item")
        }
      _ => abort("obj")
    }
    let (cl1_res, cl1_txt) = http_req(
      base_url,
      @http.Post,
      "/api/changelogs",
      headers=auth_headers("admin-tok"),
      body=Some(
        "{\"boardId\":\"\{board.id}\",\"version\":\"v2.1.0\",\"title\":\"Webhook 开放能力上线\",\"summary\":\"正式发布 Webhook 订阅与重放日志\",\"content\":\"详细说明\",\"releaseDate\":\"2026-12-28\",\"category\":\"feature\",\"published\":true,\"linkedItemIds\":[\"\{item1_id}\"]}",
      ),
    )
    assert_eq(cl1_res.code, 201)
    let cl_pub_id = match (@json.parse(cl1_txt) catch { _ => abort("json") }) {
      Object(m) =>
        match m.get("changelog") {
          Some(Object(cm)) => @roadmap_server.json_str(cm, "id", "")
          _ => abort("changelog")
        }
      _ => abort("obj")
    }
    let (cl2_res, cl2_txt) = http_req(
      base_url,
      @http.Post,
      "/api/changelogs",
      headers=auth_headers("admin-tok"),
      body=Some(
        "{\"boardId\":\"\{board.id}\",\"version\":\"v2.2.0-beta\",\"title\":\"Webhook 草稿发布计划\",\"summary\":\"尚未公开的内部草稿\",\"content\":\"内部草稿详情\",\"releaseDate\":\"2026-12-30\",\"category\":\"improvement\",\"published\":false,\"linkedItemIds\":[]}",
      ),
    )
    assert_eq(cl2_res.code, 201)
    let cl_draft_id = match (@json.parse(cl2_txt) catch { _ => abort("json") }) {
      Object(m) =>
        match m.get("changelog") {
          Some(Object(cm)) => @roadmap_server.json_str(cm, "id", "")
          _ => abort("changelog")
        }
      _ => abort("obj")
    }

    // 2. Empty term -> empty entries, isPaginated=false, cursor=null
    let (e_res, e_txt) = http_req(
      base_url,
      @http.Get,
      "/api/unified-search?term=",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(e_res.code, 200)
    let e_obj = match (@json.parse(e_txt) catch { _ => abort("bad json") }) {
      Object(m) => m
      _ => abort("expected obj")
    }
    match e_obj.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => fail("expected empty entries")
    }
    assert_eq(e_obj.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(e_obj.get("cursor"), Some(Json::null()))

    // 3. Admin sees 2 items + 2 changelogs (published + draft) = 4 hits
    let (ad_res, ad_txt) = http_req(
      base_url,
      @http.Get,
      "/api/unified-search?term=Webhook&limit=10",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(ad_res.code, 200)
    let ad_obj = match (@json.parse(ad_txt) catch { _ => abort("bad json") }) {
      Object(m) => m
      _ => abort("expected obj")
    }
    let ad_entries = match ad_obj.get("entries") {
      Some(Array(arr)) => arr
      _ => fail("expected entries")
    }
    assert_eq(ad_entries.length(), 4)
    let ad_ids : Array[String] = []
    for entry in ad_entries {
      assert_valid_roadmap_search_entry(entry)
      if entry is Object(m) {
        ad_ids.push(@roadmap_server.json_str(m, "id", ""))
      }
    }
    assert_true(ad_ids.contains("item:\{item1_id}"))
    assert_true(ad_ids.contains("item:\{item2_id}"))
    assert_true(ad_ids.contains("changelog:\{cl_pub_id}"))
    assert_true(ad_ids.contains("changelog:\{cl_draft_id}"))

    // 4. Member sees 2 items + ONLY published changelog = 3 hits (draft changelog hidden!)
    let (mem_res, mem_txt) = http_req(
      base_url,
      @http.Get,
      "/api/unified-search?q=Webhook&limit=10",
      headers=auth_headers("member-tok"),
    )
    assert_eq(mem_res.code, 200)
    let mem_obj = match (@json.parse(mem_txt) catch { _ => abort("bad json") }) {
      Object(m) => m
      _ => abort("expected obj")
    }
    let mem_entries = match mem_obj.get("entries") {
      Some(Array(arr)) => arr
      _ => fail("expected entries")
    }
    assert_eq(mem_entries.length(), 3)
    assert_false(mem_txt.contains("changelog:\{cl_draft_id}"))

    // 5. Pagination + English Accept-Language
    let en_h = auth_headers("admin-tok")
    en_h["Accept-Language"] = "en"
    let (p1_res, p1_txt) = http_req(
      base_url,
      @http.Get,
      "/api/unified-search?term=Webhook&limit=2&cursor=0",
      headers=en_h,
    )
    assert_eq(p1_res.code, 200)
    let p1_obj = match (@json.parse(p1_txt) catch { _ => abort("bad json") }) {
      Object(m) => m
      _ => abort("expected obj")
    }
    match p1_obj.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 2)
      _ => fail("expected 2 entries")
    }
    assert_eq(p1_obj.get("isPaginated"), Some(Json::boolean(true)))
    assert_eq(@roadmap_server.json_str(p1_obj, "cursor", ""), "2")
    assert_true(p1_txt.contains("Planned") || p1_txt.contains("Under Review"))

    let (p2_res, p2_txt) = http_req(
      base_url,
      @http.Get,
      "/api/unified-search?term=Webhook&limit=2&cursor=2",
      headers=en_h,
    )
    assert_eq(p2_res.code, 200)
    let p2_obj = match (@json.parse(p2_txt) catch { _ => abort("bad json") }) {
      Object(m) => m
      _ => abort("expected obj")
    }
    match p2_obj.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 2)
      _ => fail("expected 2 entries")
    }
    assert_eq(p2_obj.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(p2_obj.get("cursor"), Some(Json::null()))
    assert_true(p2_txt.contains("Changelog"))
  })
}
