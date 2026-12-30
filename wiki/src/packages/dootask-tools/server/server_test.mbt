///|
test "auth_header selects Bearer for dta_, dtp_, dts_ and Token for legacy" {
  assert_eq(
    @server.auth_header("dta_app_token_123"),
    ("Authorization", "Bearer dta_app_token_123"),
  )
  assert_eq(
    @server.auth_header("dtp_pat_token_456"),
    ("Authorization", "Bearer dtp_pat_token_456"),
  )
  assert_eq(
    @server.auth_header("dts_service_token_789"),
    ("Authorization", "Bearer dts_service_token_789"),
  )
  assert_eq(
    @server.auth_header("legacy_user_token"),
    ("Token", "legacy_user_token"),
  )
}

///|
test "normalize_avatar strips RemoteURL, nginx, loopback, and server prefixes" {
  assert_eq(@server.normalize_avatar(""), "")
  assert_eq(@server.normalize_avatar("   "), "")
  assert_eq(
    @server.normalize_avatar("{{RemoteURL}}uploads/avatar/1.png"),
    "/uploads/avatar/1.png",
  )
  assert_eq(
    @server.normalize_avatar("{{RemoteURL}}/uploads/avatar/2.png"),
    "/uploads/avatar/2.png",
  )
  assert_eq(
    @server.normalize_avatar("http://nginx/uploads/a.png"),
    "/uploads/a.png",
  )
  assert_eq(
    @server.normalize_avatar("HTTP://NGINX:8080/uploads/b.png"),
    "/uploads/b.png",
  )
  assert_eq(
    @server.normalize_avatar("https://localhost:3000/uploads/c.png"),
    "/uploads/c.png",
  )
  assert_eq(
    @server.normalize_avatar("http://127.0.0.1:8000/uploads/d.png"),
    "/uploads/d.png",
  )
  assert_eq(
    @server.normalize_avatar(
      "http://dootask.internal:9000/uploads/e.png",
      server="http://dootask.internal:9000/",
    ),
    "/uploads/e.png",
  )
  // Public external URLs are untouched
  assert_eq(
    @server.normalize_avatar("https://cdn.example.com/avatar.png"),
    "https://cdn.example.com/avatar.png",
  )
}

///|
async test "loopback http server verifies auth headers, version, user cache, and core APIs" {
  @async.with_task_group(group => {
    let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"))
    let port = srv.addr.port()
    let mut user_info_hits = 0
    let seen_auth : Array[String] = []
    let seen_versions : Array[String] = []
    let seen_paths : Array[String] = []

    group.spawn_bg(no_wait=true, () => {
      defer srv.close()
      srv.run_forever((req, body_reader, conn) => {
        let req_body = body_reader.read_all().text()
        seen_paths.push(req.path)
        match req.headers.get(@http.CaseInsensitiveString("Authorization")) {
          Some(v) => seen_auth.push("Authorization:" + v)
          None =>
            match req.headers.get(@http.CaseInsensitiveString("Token")) {
              Some(v) => seen_auth.push("Token:" + v)
              None => seen_auth.push("None")
            }
        }
        if req.headers.get(@http.CaseInsensitiveString("Version")) is Some(v) {
          seen_versions.push(v)
        }
        let json_headers : Map[@http.CaseInsensitiveString, String] = Map([])
        json_headers[@http.CaseInsensitiveString("Content-Type")] = "application/json"

        let (status, reason, resp_body) = if req.path == "/api/users/info" {
          user_info_hits += 1
          (
            200, "OK", "{\"ret\":1,\"msg\":\"success\",\"data\":{\"userid\":42,\"nickname\":\"Alice\",\"email\":\"alice@dootask.com\",\"userimg\":\"http://nginx/uploads/alice.png\",\"identity\":[\"admin\"],\"department\":[1,2],\"profession\":\"Eng\",\"bot\":0,\"department_name\":\"Core\"}}",
          )
        } else if req.path.has_prefix("/api/users/basic") {
          (
            200, "OK", "{\"ret\":1,\"msg\":\"success\",\"data\":[{\"userid\":1,\"nickname\":\"U1\",\"email\":\"u1@dt\",\"userimg\":\"{{RemoteURL}}uploads/1.png\",\"department\":[1],\"profession\":\"\",\"bot\":0,\"online\":true,\"department_name\":\"\"},{\"userid\":2,\"nickname\":\"U2\",\"email\":\"u2@dt\",\"userimg\":\"https://cdn.dt/2.png\",\"department\":[],\"profession\":\"\",\"bot\":1,\"online\":false,\"department_name\":\"\"}]}",
          )
        } else if req.path.has_prefix("/api/project/lists") {
          (
            200, "OK", "{\"ret\":1,\"msg\":\"success\",\"data\":{\"total\":1,\"data\":[{\"id\":10,\"name\":\"MoonBit SDK\"}]}}",
          )
        } else if req.path.has_prefix("/api/project/task/lists") {
          (
            200, "OK", "{\"ret\":1,\"msg\":\"success\",\"data\":{\"total\":2,\"data\":[{\"id\":101,\"project_id\":10,\"name\":\"Protocol\"}]}}",
          )
        } else if req.path.has_prefix("/api/dialog/lists") {
          (
            200, "OK", "{\"ret\":1,\"msg\":\"success\",\"data\":{\"total\":1,\"data\":[{\"id\":99,\"name\":\"General\"}]}}",
          )
        } else if req.path == "/api/dialog/msg/sendtext" ||
          req.path == "/api/dialog/msg/sendbot" ||
          req.path == "/api/apps/badge/set" ||
          req.path == "/api/apps/card/send" ||
          req.path == "/api/apps/card/update" {
          // Echo parsed request body back inside data for verification
          (
            200,
            "OK",
            "{\"ret\":1,\"msg\":\"success\",\"data\":" + req_body + "}",
          )
        } else if req.path == "/api/apps/service_token" {
          (
            200, "OK", "{\"ret\":1,\"msg\":\"success\",\"data\":{\"token\":\"dts_issued_999\",\"expired_at\":\"2026-12-25 12:00:00\",\"expires_in\":7200}}",
          )
        } else {
          (404, "Not Found", "missing")
        }
        conn.send_response(status, reason, extra_headers=json_headers)
        conn.write(resp_body)
        conn.end_response()
      })
    })

    let base = "http://127.0.0.1:\{port}"
    let client = @server.DooTaskClient::new(
      "dta_my_app_token",
      server=base,
      appid="okr",
      secret="sec_123",
      version="1.11.0",
    )

    // 1. get_user_info with avatar normalization & TTL cache hit
    let u1 = client.get_user_info()
    assert_eq(u1.userid, 42)
    assert_eq(u1.userimg, "/uploads/alice.png")
    let u2 = client.get_user_info()
    assert_eq(u2.userid, 42)
    assert_eq(user_info_hits, 1)
    let _ = client.get_user_info(no_cache=true)
    assert_eq(user_info_hits, 2)

    // 2. get_users_basic encodes userid[] query params & normalizes avatars
    let basics = client.get_users_basic([1, 2])
    assert_eq(basics.length(), 2)
    assert_eq(basics[0].userimg, "/uploads/1.png")
    assert_eq(basics[1].userimg, "https://cdn.dt/2.png")
    assert_eq(basics[1].bot, true)

    // 3. Projects, tasks, dialogs
    let projects = client.get_project_list(page=1, pagesize=20)
    assert_true(projects.stringify().contains("MoonBit SDK"))
    let tasks = client.get_project_tasks(10, page=1)
    assert_true(tasks.stringify().contains("Protocol"))
    let dialogs = client.get_dialog_list(page=1)
    assert_true(dialogs.stringify().contains("General"))

    // 4. Messaging, badges, service token, cards
    let sent_text = client.send_text_message(99, "Hello **MoonBit**")
    assert_true(sent_text.stringify().contains("\"dialog_id\":99"))
    assert_true(sent_text.stringify().contains("\"text_type\":\"md\""))

    let sent_bot = client.send_bot_message(99, "Build green", bot_name="CI Bot")
    assert_true(sent_bot.stringify().contains("\"bot_name\":\"CI Bot\""))

    let badge = client.set_app_badge(42, count=5, dot=true, menu_key="inbox")
    assert_true(badge.stringify().contains("\"appid\":\"okr\""))
    assert_true(badge.stringify().contains("\"secret\":\"sec_123\""))
    assert_true(badge.stringify().contains("\"count\":5"))

    let svc_tok = client.get_service_token()
    assert_eq(svc_tok.token, "dts_issued_999")
    assert_eq(svc_tok.expires_in, 7200)

    let card = @protocol.MessageCard::new(
      {
        title: "Approval",
        icon: None,
        status: Some({ text: "Pending", tone: @protocol.Warning, }),
      },
      fields=[{ label: "Owner", value: "Alice", }],
      actions=[
        {
          label: "Approve",
          style: Some("primary"),
          action: @protocol.Call("approve"),
        },
      ],
    )
    let sent_card = client.send_card("approval", card, "req_1", dialog_id=99)
    assert_true(sent_card.stringify().contains("\"card_type\":\"approval\""))
    assert_true(sent_card.stringify().contains("\"card_id\":\"req_1\""))

    let updated_card = client.update_card(
      "approval",
      card,
      "req_1",
      dialog_id=99,
    )
    assert_true(updated_card.stringify().contains("\"card_id\":\"req_1\""))

    // 5. Verify dts_ and legacy tokens send expected headers
    let dts_client = @server.DooTaskClient::new(svc_tok.token, server=base)
    let _ = dts_client.get("/api/dialog/lists")
    let legacy_client = @server.DooTaskClient::new(
      "legacy_tok_abc",
      server=base,
    )
    let _ = legacy_client.get("/api/dialog/lists")

    assert_eq(seen_auth[0], "Authorization:Bearer dta_my_app_token")
    assert_eq(seen_versions[0], "1.11.0")
    assert_true(seen_auth.contains("Authorization:Bearer dts_issued_999"))
    assert_true(seen_auth.contains("Token:legacy_tok_abc"))
    assert_true(
      seen_paths.contains("/api/users/basic?userid%5B%5D=1&userid%5B%5D=2"),
    )
  })
}

///|
async test "loopback http server error mapping: HTTP, -4030, -1, ApiError, DecodeError" {
  @async.with_task_group(group => {
    let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"))
    let port = srv.addr.port()

    group.spawn_bg(no_wait=true, () => {
      defer srv.close()
      srv.run_forever((req, body_reader, conn) => {
        let _ = body_reader.read_all()
        let (status, reason, body) = match req.path {
          "/api/err/http" => (502, "Bad Gateway", "upstream down")
          "/api/err/perm" =>
            (
              200, "OK", "{\"ret\":-4030,\"msg\":\"missing permission\",\"data\":{\"path\":\"project/lists\"}}",
            )
          "/api/err/auth" =>
            (200, "OK", "{\"ret\":-1,\"msg\":\"token expired\",\"data\":null}")
          "/api/err/api" =>
            (200, "OK", "{\"ret\":0,\"msg\":\"task not found\",\"data\":null}")
          "/api/err/badjson" => (200, "OK", "{not valid json")
          _ => (404, "Not Found", "")
        }
        conn.send_response(status, reason)
        conn.write(body)
        conn.end_response()
      })
    })

    let client = @server.DooTaskClient::new(
      "dtp_test_token",
      server="http://127.0.0.1:\{port}",
    )

    // HTTP 502 -> HttpError
    let mut http_err_ok = false
    try {
      let _ = client.get("/api/err/http")
    } catch {
      @server.HttpError(502, _, "upstream down") => http_err_ok = true
      _ => ()
    }
    assert_true(http_err_ok)

    // ret: -4030 -> PermissionDenied
    let mut perm_ok = false
    try {
      let _ = client.get("/api/err/perm")
    } catch {
      @server.PermissionDenied("missing permission", data=Some(_)) =>
        perm_ok = true
      _ => ()
    }
    assert_true(perm_ok)

    // ret: -1 -> Unauthorized
    let mut unauth_ok = false
    try {
      let _ = client.get("/api/err/auth")
    } catch {
      @server.Unauthorized("token expired") => unauth_ok = true
      _ => ()
    }
    assert_true(unauth_ok)

    // ret: 0 -> ApiError
    let mut api_ok = false
    try {
      let _ = client.get("/api/err/api")
    } catch {
      @server.ApiError(0, "task not found", data=None) => api_ok = true
      _ => ()
    }
    assert_true(api_ok)

    // Invalid JSON -> DecodeError
    let mut decode_ok = false
    try {
      let _ = client.get("/api/err/badjson")
    } catch {
      @server.DecodeError(_) => decode_ok = true
      _ => ()
    }
    assert_true(decode_ok)

    // Missing appid/secret -> InvalidConfig
    let mut cfg_ok = false
    let no_creds = @server.DooTaskClient::new(
      "dta_tok",
      server="http://127.0.0.1:\{port}",
      appid="",
      secret="",
    )
    try {
      let _ = no_creds.set_app_badge(1, count=1)
    } catch {
      @server.InvalidConfig(_) => cfg_ok = true
      _ => ()
    }
    assert_true(cfg_ok)
  })
}

///|
async test "loopback http server verifies query encoding, dtp_ bearer, badge batch, and timeout" {
  @async.with_task_group(group => {
    let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"))
    let port = srv.addr.port()
    let seen_paths : Array[String] = []
    let seen_auth : Array[String] = []

    group.spawn_bg(no_wait=true, () => {
      defer srv.close()
      srv.run_forever((req, body_reader, conn) => {
        let req_body = body_reader.read_all().text()
        seen_paths.push(req.path)
        if req.headers.get(@http.CaseInsensitiveString("Authorization"))
          is Some(v) {
          seen_auth.push(v)
        }
        if req.path == "/api/slow" {
          @async.sleep(300)
        }
        conn.send_response(200, "OK")
        let resp = if req.path == "/api/apps/badge/set" {
          "{\"ret\":1,\"msg\":\"success\",\"data\":" + req_body + "}"
        } else {
          "{\"ret\":1,\"msg\":\"success\",\"data\":{\"ok\":true}}"
        }
        conn.write(resp)
        conn.end_response()
      })
    })

    let client = @server.DooTaskClient::new(
      "dtp_personal_token",
      server="http://127.0.0.1:\{port}",
      appid="okr",
      secret="sec",
      timeout_ms=80,
    )

    let query : Map[String, String] = Map([])
    query["q"] = "hello world&x=1"
    let _ = client.get("/api/search/task", query~)
    assert_eq(seen_auth[0], "Bearer dtp_personal_token")
    assert_true(seen_paths[0].contains("q=hello%20world%26x%3D1"))

    let batch = client.set_app_badge_batch([1, 2, 3], count=2, dot=false)
    assert_true(batch.stringify().contains("\"userid\":[1,2,3]"))

    let mut timed_out = false
    try {
      let _ = client.get("/api/slow")
    } catch {
      @server.NetworkError(msg) => timed_out = msg == "request timeout"
      _ => ()
    }
    assert_true(timed_out)
  })
}
