///|
/// Comprehensive unit & HTTP integration tests for DooTask Payslip MoonBit Native backend.

///|
async fn make_temp_dir(prefix : String) -> String {
  let id = @plugin_kit.random_hex(6)
  let dir = "/tmp/payslip-test-\{prefix}-\{id}"
  @fs.mkdir(dir, permission=0o755, recursive=true, allow_exist=true)
  dir
}

///|
fn rm_file_quiet(path : String) -> Unit {
  let _ = @payslip_server.native_unlink(path)
}

///|
fn exec_raw_sql(conn : @sqlite3.Connection, sql : String) -> Unit raise Error {
  let mut rem : StringView = sql[:]
  while true {
    match conn.prepare_next(rem) {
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
}

///|
fn find_crlf_crlf(buf : Array[Byte]) -> Int? {
  if buf.length() < 4 {
    return None
  }
  for i = 0; i <= buf.length() - 4; i = i + 1 {
    if buf[i] == b'\r' &&
      buf[i + 1] == b'\n' &&
      buf[i + 2] == b'\r' &&
      buf[i + 3] == b'\n' {
      return Some(i)
    }
  }
  None
}

///|
async fn raw_http_request_bytes(
  port : Int,
  meth : String,
  path : String,
  headers~ : Array[(String, String)] = [],
  body~ : String = "",
) -> (Int, Map[String, String], Bytes) {
  let addr = @socket.Addr::parse("127.0.0.1:\{port}")
  let conn = @socket.Tcp::connect(addr)
  defer conn.close()
  let body_bytes = @utf8.encode(body)
  let req = StringBuilder()
  req.write_string("\{meth} \{path} HTTP/1.1\r\n")
  req.write_string("Host: 127.0.0.1:\{port}\r\n")
  req.write_string("Connection: close\r\n")
  if body_bytes.length() > 0 || meth == "POST" || meth == "PUT" || meth == "PATCH" {
    req.write_string("Content-Length: \{body_bytes.length()}\r\n")
  }
  for h in headers {
    req.write_string("\{h.0}: \{h.1}\r\n")
  }
  req.write_string("\r\n")
  conn.write(@utf8.encode(req.to_string()))
  if body_bytes.length() > 0 {
    conn.write(body_bytes)
  }

  // Read response headers incrementally (do not block on keep-alive EOF)
  let raw_buf : Array[Byte] = []
  let mut sep_opt : Int? = None
  while sep_opt is None {
    match conn.read_some() {
      None => break
      Some(chunk) => {
        if chunk.length() == 0 {
          break
        }
        for b in chunk {
          raw_buf.push(b)
        }
        sep_opt = find_crlf_crlf(raw_buf)
      }
    }
  }

  let sep = match sep_opt {
    None => return (0, Map([]), Bytes::from_array(raw_buf))
    Some(i) => i
  }

  let head_arr : Array[Byte] = []
  for i = 0; i < sep; i = i + 1 {
    head_arr.push(raw_buf[i])
  }
  let head = @utf8.decode(Bytes::from_array(head_arr)) catch { _ => "" }
  let lines : Array[String] = []
  for line in head.split("\r\n") {
    lines.push(line.to_owned())
  }
  let mut status = 0
  if lines.length() > 0 {
    let parts : Array[String] = []
    for p in lines[0].split(" ") {
      parts.push(p.to_owned())
    }
    if parts.length() >= 2 {
      status = @string.parse_int(parts[1]) catch { _ => 0 }
    }
  }
  let hdrs : Map[String, String] = Map([])
  for i = 1; i < lines.length(); i = i + 1 {
    match lines[i].find(":") {
      Some(c) => {
        let k = lines[i][:c].to_owned().trim().to_owned().to_lower()
        let v = lines[i][c + 1:].to_owned().trim().to_owned()
        hdrs[k] = v
      }
      None => ()
    }
  }

  if meth == "HEAD" {
    return (status, hdrs, Bytes::from_array([]))
  }

  let body_buf : Array[Byte] = []
  for i = sep + 4; i < raw_buf.length(); i = i + 1 {
    body_buf.push(raw_buf[i])
  }

  let content_len : Int? = match hdrs.get("content-length") {
    Some(cl_s) => Some(@string.parse_int(cl_s) catch { _ => 0 })
    None => None
  }
  match content_len {
    Some(expected) =>
      while body_buf.length() < expected {
        match conn.read_some() {
          None => break
          Some(chunk) => {
            if chunk.length() == 0 {
              break
            }
            for b in chunk {
              body_buf.push(b)
            }
          }
        }
      }
    None =>
      // Chunked or close-delimited fallback
      while true {
        let cur = @utf8.decode(Bytes::from_array(body_buf)) catch { _ => "" }
        if hdrs.get("transfer-encoding").unwrap_or("").to_lower().contains("chunked") &&
          cur.has_suffix("0\r\n\r\n") {
          break
        }
        match conn.read_some() {
          None => break
          Some(chunk) => {
            if chunk.length() == 0 {
              break
            }
            for b in chunk {
              body_buf.push(b)
            }
          }
        }
      }
  }

  (status, hdrs, Bytes::from_array(body_buf))
}

///|
async fn raw_http_request(
  port : Int,
  meth : String,
  path : String,
  headers~ : Array[(String, String)] = [],
  body~ : String = "",
) -> (Int, Map[String, String], String) {
  let (status, hdrs, raw_bytes) = raw_http_request_bytes(
    port,
    meth,
    path,
    headers~,
    body~,
  )
  let resp_body = @utf8.decode(raw_bytes) catch { _ => "" }
  (status, hdrs, resp_body)
}

///|
fn parse_json_str(s : String) -> Json {
  @json.parse(s) catch { _ => Json::null() }
}

///|
test "scrypt: byte-for-byte cross-verification with Node.js crypto.scryptSync vectors" {
  // Vectors generated by Node.js v24.18.0:
  //   crypto.scryptSync(pw.trim(), Buffer.from(saltHex, 'hex'), 32).toString('hex')
  let vectors : Array[(String, String, String)] = [
    (
      "123456",
      "00112233445566778899aabbccddeeff",
      "00112233445566778899aabbccddeeff:420c5c75bf7dc6971b80e3f7599bcbd7b97f6f42f1d943d308085c746c34435d",
    ),
    (
      "工资条密码!@#2026",
      "deadbeefcafebabe0123456789abcdef",
      "deadbeefcafebabe0123456789abcdef:b8edc92e16beaed3901e04d9e4ba6e159818535074407bdc09f7095e1e27a04a",
    ),
    (
      "  spaced-pw  ",
      "a1b2c3d4e5f60718293a4b5c6d7e8f90",
      "a1b2c3d4e5f60718293a4b5c6d7e8f90:44386706ce2aaeb63cadd229ea61fef2892fd981772badd6039cb48e6e4fe827",
    ),
    (
      "a",
      "ffffffffffffffffffffffffffffffff",
      "ffffffffffffffffffffffffffffffff:04a24aa2ccc6a75c1c229dcfa84400da71e2c1d3e728a899f7ea7d68a13c5cda",
    ),
  ]

  for vec in vectors {
    let (plain, salt_hex, expected_stored) = vec
    let salt = @plugin_kit.hex_to_bytes(salt_hex).unwrap()
    let produced = @payslip_server.hash_view_password_with_salt(plain, salt).unwrap()
    assert_eq(produced, expected_stored)
    // Exact verification & trimmed verification
    assert_true(
      @payslip_server.verify_view_password_hash(
        Some(expected_stored),
        Some(plain),
      ),
    )
    assert_true(
      @payslip_server.verify_view_password_hash(
        Some(expected_stored),
        Some("  \{plain}  "),
      ),
    )
    // Wrong / empty password rejected
    assert_false(
      @payslip_server.verify_view_password_hash(
        Some(expected_stored),
        Some(plain + "x"),
      ),
    )
    assert_false(
      @payslip_server.verify_view_password_hash(Some(expected_stored), Some("")),
    )
    assert_false(
      @payslip_server.verify_view_password_hash(Some(expected_stored), None),
    )
  }

  // Disabled protection (no stored hash) always allows
  assert_true(@payslip_server.verify_view_password_hash(None, None))
  assert_true(@payslip_server.verify_view_password_hash(Some(""), None))

  // Corrupted stored format rejected
  assert_false(
    @payslip_server.verify_view_password_hash(
      Some("not-hex:abcd"),
      Some("123456"),
    ),
  )
  assert_false(
    @payslip_server.verify_view_password_hash(Some("0011:"), Some("123456")),
  )

  // Random salt round-trip
  let h1 = @payslip_server.hash_view_password("Secret#2026").unwrap()
  let h2 = @payslip_server.hash_view_password("Secret#2026").unwrap()
  assert_true(h1 != h2) // distinct random 16-byte salts
  assert_true(
    @payslip_server.verify_view_password_hash(Some(h1), Some("Secret#2026")),
  )
  assert_true(
    @payslip_server.verify_view_password_hash(Some(h2), Some("Secret#2026")),
  )
  assert_false(
    @payslip_server.verify_view_password_hash(Some(h1), Some("Wrong#2026")),
  )
}

///|
async test "db: legacy REAL yuan to INTEGER cents migration is exact and idempotent" {
  let dir = make_temp_dir("mig")
  let db_path = "\{dir}/payslip.db"
  defer rm_file_quiet(db_path)
  defer rm_file_quiet("\{db_path}-wal")
  defer rm_file_quiet("\{db_path}-shm")

  // Create legacy schema with REAL yuan columns and missing newer columns
  let raw = @sqlite3.Connection::open(db_path)
  exec_raw_sql(
    raw,
    "CREATE TABLE payslips (\n" +
    "  id INTEGER PRIMARY KEY AUTOINCREMENT,\n" +
    "  user_id INTEGER NOT NULL,\n" +
    "  period TEXT NOT NULL,\n" +
    "  gross REAL NOT NULL DEFAULT 0,\n" +
    "  deduction REAL NOT NULL DEFAULT 0,\n" +
    "  net REAL NOT NULL DEFAULT 0,\n" +
    "  items TEXT,\n" +
    "  remark TEXT,\n" +
    "  created_by INTEGER NOT NULL,\n" +
    "  created_at TEXT NOT NULL DEFAULT '2026-01-15 08:00:00',\n" +
    "  updated_at TEXT NOT NULL DEFAULT '2026-01-15 08:00:00',\n" +
    "  UNIQUE(user_id, period)\n" +
    ");\n" +
    "INSERT INTO payslips (user_id, period, gross, deduction, net, items, remark, created_by) VALUES\n" +
    "  (7, '2026-01', 12000.5, 1500.25, 10500.25, '[{\"label\":\"基本工资\",\"amount\":12000.5,\"type\":\"earning\"},{\"label\":\"社保\",\"amount\":1500.25,\"type\":\"deduction\"}]', 'legacy', 1);",
  )
  raw.close()

  // First open triggers migration
  let store1 = @payslip_server.Store::open(db_path, skip_seed=true)
  let page1 = store1.list_payslips()
  assert_eq(page1.total, 1)
  let row1 = page1.items[0]
  assert_eq(row1.gross, 1_200_050L)
  assert_eq(row1.deduction, 150_025L)
  assert_eq(row1.net, 1_050_025L)
  assert_eq(row1.status, "issued")
  assert_eq(row1.issued_at, Some("2026-01-15 08:00:00"))
  assert_eq(row1.items.length(), 2)
  assert_eq(row1.items[0].amount, 1_200_050L)
  assert_eq(row1.items[1].amount, 150_025L)
  store1.close()

  // Second open MUST be idempotent (no second ×100 scaling)
  let store2 = @payslip_server.Store::open(db_path, skip_seed=true)
  let page2 = store2.list_payslips()
  assert_eq(page2.items[0].gross, 1_200_050L)
  assert_eq(page2.items[0].net, 1_050_025L)
  store2.close()
}

///|
async test "http: permissions, view-password redaction, batch validation, cost guard, ack archive, backup restore, static cache & 404" {
  let dir = make_temp_dir("http")
  let static_dir = "\{dir}/public"
  let assets_dir = "\{static_dir}/assets"
  @fs.mkdir(assets_dir, permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file("\{static_dir}/index.html", @utf8.encode("<!doctype html><html><body>Payslip SPA</body></html>"))
  @fs.write_file("\{assets_dir}/app-abc123.js", @utf8.encode("console.log('payslip-plain');"))
  @fs.write_file("\{assets_dir}/app-abc123.js.br", @utf8.encode("BR_COMPRESSED_PAYLOAD"))
  @fs.write_file("\{assets_dir}/app-abc123.js.gz", @utf8.encode("GZ_COMPRESSED_PAYLOAD"))

  let db_path = "\{dir}/payslip.db"
  let config : @payslip_server.AppConfig = {
    data_dir: dir,
    db_path,
    static_dir,
    dootask_server: "http://127.0.0.1:9",
    app_id: "payslip",
    app_secret: "",
    admin_user_ids: [10],
    skip_seed: true,
    version: "0.3.0-test",
    dev_bypass_auth: false,
  }
  let app = @payslip_server.AppState::init(config)
  defer app.close()

  // Auth hook: admin-tok -> uid=10 (admin); emp20-tok -> uid=20 (employee); emp30-tok -> uid=30 (employee)
  app.set_auth_hook(
    Some(fn(tok) {
      match tok {
        Some("admin-tok") => Some({ user_id: 10, is_admin: true })
        Some("emp20-tok") => Some({ user_id: 20, is_admin: false })
        Some("emp30-tok") => Some({ user_id: 30, is_admin: false })
        _ => None
      }
    }),
  )
  app.set_notify_hook(Some(fn(_uid, _text) { true }))
  app.set_resolve_user_hook(
    Some(fn(uid) {
      match uid {
        10 => Some({ userid: 10, nickname: "管理员张", email: Some("admin@co.com") })
        20 => Some({ userid: 20, nickname: "员工李", email: Some("li@co.com") })
        30 => Some({ userid: 30, nickname: "员工王", email: Some("wang@co.com") })
        _ => None
      }
    }),
  )
  app.set_search_key_hook(
    Some(fn(key) {
      if key == "li@co.com" || key == "员工李" {
        Some(@payslip_server.Found(20, "员工李"))
      } else {
        Some(@payslip_server.Failed("未匹配到用户"))
      }
    }),
  )

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  defer srv.close()
  let port = srv.addr.port()

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))

    let admin_hdr = [("Authorization", "Bearer admin-tok"), ("Content-Type", "application/json")]
    let emp20_hdr = [("Authorization", "Bearer emp20-tok"), ("Content-Type", "application/json")]
    let emp30_hdr = [("Authorization", "Bearer emp30-tok"), ("Content-Type", "application/json")]

    // 1. Healthcheck & Ping (both prefixed and unprefixed, GET and HEAD)
    let (s_hz1, h_hz1, b_hz1) = raw_http_request(port, "GET", "/healthz")
    assert_eq(s_hz1, 200)
    assert_eq(h_hz1.get("cache-control"), Some("no-store"))
    assert_true(b_hz1.contains("\"ok\":true"))
    assert_true(b_hz1.contains("0.3.0-test"))

    let (s_hz2, _, _) = raw_http_request(port, "HEAD", "/apps/payslip/healthz")
    assert_eq(s_hz2, 200)

    let (s_ping1, h_ping1, b_ping1) = raw_http_request(port, "GET", "/api/ping")
    assert_eq(s_ping1, 200)
    assert_eq(h_ping1.get("cache-control"), Some("no-store"))
    assert_true(b_ping1.contains("\"ok\":true"))
    assert_true(b_ping1.contains("0.3.0-test"))

    let (s_ping2, _, _) = raw_http_request(port, "GET", "/apps/payslip/api/ping")
    assert_eq(s_ping2, 200)

    // 2. Guest / Employee / Admin identity
    let (s_me_guest, _, b_me_guest) = raw_http_request(port, "GET", "/api/me")
    assert_eq(s_me_guest, 200)
    assert_true(b_me_guest.contains("\"userId\":0"))
    assert_true(b_me_guest.contains("\"isAdmin\":false"))

    let (s_me_emp, _, b_me_emp) = raw_http_request(port, "GET", "/api/me", headers=emp20_hdr)
    assert_eq(s_me_emp, 200)
    assert_true(b_me_emp.contains("\"userId\":20"))
    assert_true(b_me_emp.contains("\"isAdmin\":false"))

    // 2b. Security guard: ALL business /api/* endpoints without Token (or with invalid Token) MUST strictly return 401
    let unauth_endpoints : Array[(String, String, String)] = [
      ("GET", "/api/payslips", ""),
      ("GET", "/apps/payslip/api/payslips", ""),
      ("POST", "/api/payslips", "{\"userId\":20,\"period\":\"2026-06\",\"gross\":100000,\"deduction\":0}"),
      ("PATCH", "/api/payslips/1", "{\"status\":\"issued\"}"),
      ("DELETE", "/api/payslips/1", ""),
      ("POST", "/api/payslips/1/view", ""),
      ("POST", "/api/payslips/1/ack", "{}"),
      ("GET", "/api/payslips/1/signature", ""),
      ("GET", "/api/payslips/1/disputes", ""),
      ("POST", "/api/payslips/1/disputes", "{\"message\":\"test\"}"),
      ("POST", "/api/payslips/1/note", "{\"remark\":\"hi\"}"),
      ("POST", "/api/payslips/1/remind", ""),
      ("POST", "/api/payslips/1/renotify", ""),
      ("GET", "/api/payslips/batch", ""),
      ("POST", "/api/payslips/batch", "{\"period\":\"2026-06\",\"rows\":[]}"),
      ("POST", "/api/payslips/batch/validate", "{\"rows\":[]}"),
      ("GET", "/api/payslips/batch/1", ""),
      ("POST", "/api/payslips/batch/1", "{\"action\":\"revoke\"}"),
      ("DELETE", "/api/payslips/batch/1", ""),
      ("GET", "/api/payslips/unviewed", ""),
      ("GET", "/api/payslips/scheduled", ""),
      ("GET", "/api/payslips/notify-failed", ""),
      ("GET", "/api/view-password", ""),
      ("PUT", "/api/view-password", "{\"password\":\"1234\"}"),
      ("POST", "/api/view-password/verify", "{\"password\":\"1234\"}"),
      ("GET", "/api/settings/cost", ""),
      ("PUT", "/api/settings/cost", "{}"),
      ("GET", "/api/settings/notify-template", ""),
      ("PUT", "/api/settings/notify-template", "{}"),
      ("GET", "/api/salary-templates", ""),
      ("POST", "/api/salary-templates", "{}"),
      ("PUT", "/api/salary-templates/1", "{}"),
      ("DELETE", "/api/salary-templates/1", ""),
      ("GET", "/api/disputes", ""),
      ("PATCH", "/api/disputes/1", "{\"resolve\":true}"),
      ("GET", "/api/audit", ""),
      ("GET", "/api/backups", ""),
      ("POST", "/api/backups", ""),
      ("GET", "/api/backups/payslip-20260101-000000.db", ""),
      ("POST", "/api/backups/payslip-20260101-000000.db", ""),
      ("DELETE", "/api/backups/payslip-20260101-000000.db", ""),
      ("POST", "/api/users/resolve", "{\"ids\":[20]}"),
    ]
    for ep in unauth_endpoints {
      let (m, p, b) = ep
      let (st_no_tok, _, _) = raw_http_request(
        port,
        m,
        p,
        headers=[("Content-Type", "application/json")],
        body=b,
      )
      assert_eq(st_no_tok, 401)
    }
    let (st_bad_tok, _, _) = raw_http_request(
      port,
      "GET",
      "/api/payslips",
      headers=[("Authorization", "Bearer invalid-token-xyz")],
    )
    assert_eq(st_bad_tok, 401)

    // 3. Permission isolation: employee gets 403 on admin endpoints
    let (s_forb1, _, _) = raw_http_request(
      port,
      "POST",
      "/api/payslips",
      headers=emp20_hdr,
      body="{\"userId\":20,\"period\":\"2026-06\",\"gross\":100000,\"deduction\":0}",
    )
    assert_eq(s_forb1, 403)
    let (s_forb2, _, _) = raw_http_request(port, "GET", "/api/audit", headers=emp20_hdr)
    assert_eq(s_forb2, 403)
    let (s_forb3, _, _) = raw_http_request(port, "GET", "/api/backups", headers=emp20_hdr)
    assert_eq(s_forb3, 403)
    let (s_forb4, _, _) = raw_http_request(port, "PUT", "/api/view-password", headers=emp20_hdr, body="{\"password\":\"1234\"}")
    assert_eq(s_forb4, 403)

    // 4. Admin creates an issued payslip for emp20, a draft for emp20, and an issued for emp30
    let (s_c1, _, b_c1) = raw_http_request(
      port,
      "POST",
      "/apps/payslip/api/payslips",
      headers=admin_hdr,
      body="{\"userId\":20,\"period\":\"2026-06\",\"gross\":1500000,\"deduction\":230000,\"items\":[{\"label\":\"基本工资\",\"amount\":1500000,\"type\":\"earning\"},{\"label\":\"社保\",\"amount\":230000,\"type\":\"deduction\"}],\"status\":\"issued\"}",
    )
    assert_eq(s_c1, 201)
    let p1_id = match parse_json_str(b_c1) {
      Object(m) =>
        match m.get("data") {
          Some(Object(d)) =>
            match d.get("id") {
              Some(Number(n, ..)) => n.to_int()
              _ => 0
            }
          _ => 0
        }
      _ => 0
    }
    assert_true(p1_id > 0)

    let (s_c2, _, _) = raw_http_request(
      port,
      "POST",
      "/api/payslips",
      headers=admin_hdr,
      body="{\"userId\":20,\"period\":\"2026-07\",\"gross\":1500000,\"deduction\":200000,\"status\":\"draft\"}",
    )
    assert_eq(s_c2, 201)

    let (s_c3, _, _) = raw_http_request(
      port,
      "POST",
      "/api/payslips",
      headers=admin_hdr,
      body="{\"userId\":30,\"period\":\"2026-06\",\"gross\":1000000,\"deduction\":100000,\"status\":\"issued\"}",
    )
    assert_eq(s_c3, 201)

    // Employee 20 MUST ONLY see their own issued payslip (total=1, even if passing status=draft)
    let (s_l_emp, _, b_l_emp) = raw_http_request(
      port,
      "GET",
      "/api/payslips?status=draft",
      headers=emp20_hdr,
    )
    assert_eq(s_l_emp, 200)
    assert_true(b_l_emp.contains("\"total\":1"))
    assert_true(b_l_emp.contains("1270000"))
    assert_false(b_l_emp.contains("2026-07"))

    // 5. View password protection: Node-compatible scrypt, UTF-8 Base64 header (PS-P1-1),
    //    legacy ASCII fallback, and per-user brute-force rate limit / 429 lockout (PS-P1-2)
    let (s_pw_set, _, b_pw_set) = raw_http_request(
      port,
      "PUT",
      "/api/view-password",
      headers=admin_hdr,
      body="{\"password\":\"工资条密码!@#2026\"}",
    )
    assert_eq(s_pw_set, 200)
    assert_true(b_pw_set.contains("\"configured\":true"))

    // Employee without password header gets redacted (net=0, locked=true) without incrementing fail count
    let (s_locked, _, b_locked) = raw_http_request(port, "GET", "/api/payslips", headers=emp20_hdr)
    assert_eq(s_locked, 200)
    assert_true(b_locked.contains("\"locked\":true"))
    assert_true(b_locked.contains("\"net\":0"))
    assert_false(b_locked.contains("1270000"))

    // 4 wrong attempts -> 200 ok:false, then 5th correct attempt -> 200 ok:true and clears counter
    for _ in 0..<4 {
      let (s_v_bad, _, b_v_bad) = raw_http_request(
        port,
        "POST",
        "/api/view-password/verify",
        headers=emp20_hdr,
        body="{\"password\":\"wrong\"}",
      )
      assert_eq(s_v_bad, 200)
      assert_true(b_v_bad.contains("\"ok\":false"))
    }

    let (s_v_ok, _, b_v_ok) = raw_http_request(
      port,
      "POST",
      "/api/view-password/verify",
      headers=emp20_hdr,
      body="{\"password\":\"工资条密码!@#2026\"}",
    )
    assert_eq(s_v_ok, 200)
    assert_true(b_v_ok.contains("\"ok\":true"))

    // Employee with UTF-8 Base64 x-view-password-b64 header (pure ASCII) unlocks Chinese password!
    let pw_b64 = @plugin_kit.base64_encode(@utf8.encode("工资条密码!@#2026"))
    let emp20_unlocked_b64 = [
      ("Authorization", "Bearer emp20-tok"),
      ("x-view-password-b64", pw_b64),
    ]
    let (s_unlocked, _, b_unlocked) = raw_http_request(
      port,
      "GET",
      "/api/payslips",
      headers=emp20_unlocked_b64,
    )
    assert_eq(s_unlocked, 200)
    assert_true(b_unlocked.contains("1270000"))
    assert_false(b_unlocked.contains("\"locked\":true"))

    // Invalid/corrupted x-view-password-b64 header must not crash and returns redacted response
    let (s_bad_b64, _, b_bad_b64) = raw_http_request(
      port,
      "GET",
      "/api/payslips",
      headers=[
        ("Authorization", "Bearer emp20-tok"),
        ("x-view-password-b64", "%%%not-valid-base64%%%"),
      ],
    )
    assert_eq(s_bad_b64, 200)
    assert_true(b_bad_b64.contains("\"locked\":true"))
    // Clear emp20's single failure from corrupted header via valid unlock
    let (s_v_rst, _, _) = raw_http_request(
      port,
      "POST",
      "/api/view-password/verify",
      headers=emp20_hdr,
      body="{\"password\":\"工资条密码!@#2026\"}",
    )
    assert_eq(s_v_rst, 200)

    // 5 consecutive wrong attempts on /api/view-password/verify -> 5th triggers 429 + retryAfterSec
    for _ in 0..<4 {
      let (st_w, _, bd_w) = raw_http_request(
        port,
        "POST",
        "/api/view-password/verify",
        headers=emp20_hdr,
        body="{\"password\":\"wrong-pass\"}",
      )
      assert_eq(st_w, 200)
      assert_true(bd_w.contains("\"ok\":false"))
    }
    let (s_lock_429, h_lock_429, b_lock_429) = raw_http_request(
      port,
      "POST",
      "/api/view-password/verify",
      headers=emp20_hdr,
      body="{\"password\":\"wrong-pass\"}",
    )
    assert_eq(s_lock_429, 429)
    assert_true(b_lock_429.contains("\"retryAfterSec\":900"))
    assert_eq(h_lock_429.get("retry-after"), Some("900"))

    // While locked out, even the CORRECT password is rejected with 429 on both /verify and GET /payslips
    let (s_lock_ok_429, _, b_lock_ok_429) = raw_http_request(
      port,
      "POST",
      "/api/view-password/verify",
      headers=[
        ("Authorization", "Bearer emp20-tok"),
        ("Content-Type", "application/json"),
        ("x-lang", "en"),
      ],
      body="{\"password\":\"工资条密码!@#2026\"}",
    )
    assert_eq(s_lock_ok_429, 429)
    assert_true(b_lock_ok_429.contains("Too many incorrect view password attempts"))
    assert_true(b_lock_ok_429.contains("\"retryAfterSec\":"))

    let (s_lock_get_429, _, b_lock_get_429) = raw_http_request(
      port,
      "GET",
      "/api/payslips",
      headers=emp20_unlocked_b64,
    )
    assert_eq(s_lock_get_429, 429)
    assert_true(b_lock_get_429.contains("\"retryAfterSec\":"))

    // Per-user isolation: emp30 is NOT locked out when emp20 is locked out
    let (s_emp30_ok, _, b_emp30_ok) = raw_http_request(
      port,
      "POST",
      "/api/view-password/verify",
      headers=emp30_hdr,
      body="{\"password\":\"工资条密码!@#2026\"}",
    )
    assert_eq(s_emp30_ok, 200)
    assert_true(b_emp30_ok.contains("\"ok\":true"))

    // Brute-force via GET /api/payslips password header ALSO locks out on 5th consecutive wrong attempt
    let bad_b64 = @plugin_kit.base64_encode(@utf8.encode("bad-hdr-pw"))
    let emp30_bad_hdr = [
      ("Authorization", "Bearer emp30-tok"),
      ("x-view-password-b64", bad_b64),
    ]
    for _ in 0..<4 {
      let (st_g, _, bd_g) = raw_http_request(
        port,
        "GET",
        "/api/payslips",
        headers=emp30_bad_hdr,
      )
      assert_eq(st_g, 200)
      assert_true(bd_g.contains("\"locked\":true"))
    }
    let (s_emp30_429, _, b_emp30_429) = raw_http_request(
      port,
      "GET",
      "/api/payslips",
      headers=emp30_bad_hdr,
    )
    assert_eq(s_emp30_429, 429)
    assert_true(b_emp30_429.contains("\"retryAfterSec\":900"))

    // Admin changing view password clears ALL users' failure/lockout counters AND verify legacy ASCII x-view-password
    let (s_pw_ascii, _, b_pw_ascii) = raw_http_request(
      port,
      "PUT",
      "/api/view-password",
      headers=admin_hdr,
      body="{\"password\":\"AsciiPass#99\"}",
    )
    assert_eq(s_pw_ascii, 200)
    assert_true(b_pw_ascii.contains("\"configured\":true"))

    // Both emp20 and emp30 are immediately unlocked after admin password update
    let (s_legacy_hdr, _, b_legacy_hdr) = raw_http_request(
      port,
      "GET",
      "/api/payslips",
      headers=[
        ("Authorization", "Bearer emp20-tok"),
        ("x-view-password", "AsciiPass#99"),
      ],
    )
    assert_eq(s_legacy_hdr, 200)
    assert_true(b_legacy_hdr.contains("1270000"))
    assert_false(b_legacy_hdr.contains("\"locked\":true"))

    let (s_emp30_after_reset, _, b_emp30_after_reset) = raw_http_request(
      port,
      "POST",
      "/api/view-password/verify",
      headers=emp30_hdr,
      body="{\"password\":\"AsciiPass#99\"}",
    )
    assert_eq(s_emp30_after_reset, 200)
    assert_true(b_emp30_after_reset.contains("\"ok\":true"))

    // Clear view password
    let (s_pw_clr, _, b_pw_clr) = raw_http_request(
      port,
      "PUT",
      "/api/view-password",
      headers=admin_hdr,
      body="{\"password\":\"\"}",
    )
    assert_eq(s_pw_clr, 200)
    assert_true(b_pw_clr.contains("\"configured\":false"))

    // 6. Employee view (with PS-P2-1 ownership 403/404 check), ack (with signature), signature isolation, and ack archive on forced reissue
    let (s_view_404, _, _) = raw_http_request(
      port,
      "POST",
      "/api/payslips/999999/view",
      headers=emp20_hdr,
    )
    assert_eq(s_view_404, 404)

    let (s_view_403_other, _, _) = raw_http_request(
      port,
      "POST",
      "/api/payslips/\{p1_id}/view",
      headers=emp30_hdr,
    )
    assert_eq(s_view_403_other, 403)

    let (s_view_403_admin, _, _) = raw_http_request(
      port,
      "POST",
      "/api/payslips/\{p1_id}/view",
      headers=admin_hdr,
    )
    assert_eq(s_view_403_admin, 403)

    let (s_view, _, b_view) = raw_http_request(
      port,
      "POST",
      "/api/payslips/\{p1_id}/view",
      headers=emp20_hdr,
    )
    assert_eq(s_view, 200)
    assert_false(b_view.contains("\"viewedAt\":null"))

    let (s_ack, _, b_ack) = raw_http_request(
      port,
      "POST",
      "/api/payslips/\{p1_id}/ack",
      headers=emp20_hdr,
      body="{\"feedback\":\"核对无误\",\"signature\":\"data:image/png;base64,iVBORw0KGgo=\"}",
    )
    assert_eq(s_ack, 200)
    assert_true(b_ack.contains("\"hasSignature\":true"))

    // Third-party employee cannot view emp20's signature (403); owner and admin can (200)
    let (s_sig_forb, _, _) = raw_http_request(
      port,
      "GET",
      "/api/payslips/\{p1_id}/signature",
      headers=emp30_hdr,
    )
    assert_eq(s_sig_forb, 403)
    let (s_sig_ok, _, b_sig_ok) = raw_http_request(
      port,
      "GET",
      "/api/payslips/\{p1_id}/signature",
      headers=emp20_hdr,
    )
    assert_eq(s_sig_ok, 200)
    assert_true(b_sig_ok.contains("data:image/png;base64,iVBORw0KGgo="))

    // Reissuing acked payslip without force -> 409 needConfirm
    let (s_re_409, _, b_re_409) = raw_http_request(
      port,
      "PATCH",
      "/api/payslips/\{p1_id}",
      headers=admin_hdr,
      body="{\"status\":\"issued\"}",
    )
    assert_eq(s_re_409, 409)
    assert_true(b_re_409.contains("\"needConfirm\":true"))

    // With force=true -> succeeds and archives ack
    let (s_re_ok, _, b_re_ok) = raw_http_request(
      port,
      "PATCH",
      "/api/payslips/\{p1_id}",
      headers=admin_hdr,
      body="{\"status\":\"issued\",\"force\":true}",
    )
    assert_eq(s_re_ok, 200)
    assert_true(b_re_ok.contains("\"acknowledgedAt\":null"))

    // 7. Batch validate & commit
    let (s_bval, _, b_bval) = raw_http_request(
      port,
      "POST",
      "/api/payslips/batch/validate",
      headers=admin_hdr,
      body="{\"rows\":[{\"idx\":0,\"email\":\"li@co.com\",\"period\":\"2026-08\",\"items\":[{\"label\":\"基本工资\",\"amount\":1000000,\"type\":\"earning\"}]},{\"idx\":1,\"period\":\"bad\",\"items\":[]}]}",
    )
    assert_eq(s_bval, 200)
    assert_true(b_bval.contains("\"userId\":20"))
    assert_true(b_bval.contains("缺少员工标识"))

    let (s_bcom, _, b_bcom) = raw_http_request(
      port,
      "POST",
      "/api/payslips/batch",
      headers=admin_hdr,
      body="{\"period\":\"2026-08\",\"status\":\"draft\",\"rows\":[{\"idx\":0,\"userId\":20,\"period\":\"2026-08\",\"items\":[{\"label\":\"基本工资\",\"amount\":1000000,\"type\":\"earning\"}]},{\"idx\":1,\"userId\":30,\"period\":\"2026-08\",\"items\":[{\"label\":\"负值\",\"amount\":-5,\"type\":\"earning\"}]}]}",
    )
    assert_eq(s_bcom, 201)
    assert_true(b_bcom.contains("\"total\":1"))
    assert_true(b_bcom.contains("\"ok\":false"))

    // 8. Cost guard (409 needConfirm -> confirm:true)
    let (s_cost, _, _) = raw_http_request(
      port,
      "PUT",
      "/api/settings/cost",
      headers=admin_hdr,
      body="{\"monthlyTotalCents\":500000,\"perPersonNetCents\":300000,\"companyName\":\"测试科技\"}",
    )
    assert_eq(s_cost, 200)

    // Non-admin only receives companyName
    let (s_cost_emp, _, b_cost_emp) = raw_http_request(
      port,
      "GET",
      "/api/settings/cost",
      headers=emp20_hdr,
    )
    assert_eq(s_cost_emp, 200)
    assert_true(b_cost_emp.contains("测试科技"))
    assert_true(b_cost_emp.contains("\"monthlyTotalCents\":null"))

    let (s_cg_409, _, b_cg_409) = raw_http_request(
      port,
      "POST",
      "/api/payslips",
      headers=admin_hdr,
      body="{\"userId\":20,\"period\":\"2026-09\",\"gross\":600000,\"deduction\":100000,\"status\":\"issued\"}",
    )
    assert_eq(s_cg_409, 409)
    assert_true(b_cg_409.contains("\"needConfirm\":true"))

    let (s_cg_ok, _, _) = raw_http_request(
      port,
      "POST",
      "/api/payslips",
      headers=admin_hdr,
      body="{\"userId\":20,\"period\":\"2026-09\",\"gross\":600000,\"deduction\":100000,\"status\":\"issued\",\"confirm\":true}",
    )
    assert_eq(s_cg_ok, 201)

    // 9. Backup create -> download link -> modify DB -> restore -> verify rollback
    let (s_bk, _, b_bk) = raw_http_request(port, "POST", "/api/backups", headers=admin_hdr)
    assert_eq(s_bk, 200)
    let bk_name = match parse_json_str(b_bk) {
      Object(m) =>
        match m.get("data") {
          Some(Object(d)) =>
            match d.get("name") {
              Some(String(s)) => s
              _ => ""
            }
          _ => ""
        }
      _ => ""
    }
    assert_true(@payslip_server.is_valid_backup_name(bk_name))

    let (s_dl_link, _, b_dl_link) = raw_http_request(
      port,
      "GET",
      "/api/backups/\{bk_name}",
      headers=admin_hdr,
    )
    assert_eq(s_dl_link, 200)
    let dl_url = match parse_json_str(b_dl_link) {
      Object(m) =>
        match m.get("data") {
          Some(Object(d)) =>
            match d.get("url") {
              Some(String(s)) => s
              _ => ""
            }
          _ => ""
        }
      _ => ""
    }
    assert_true(dl_url.has_prefix("/apps/payslip/api/downloads/"))

    let (s_dl_bin, h_dl_bin, b_dl_bytes) = raw_http_request_bytes(port, "GET", dl_url)
    assert_eq(s_dl_bin, 200)
    assert_eq(h_dl_bin.get("cache-control"), Some("no-store"))
    let sqlite_magic = b"SQLite format 3\x00"
    assert_true(b_dl_bytes.length() >= sqlite_magic.length())
    for i in 0..<sqlite_magic.length() {
      assert_eq(b_dl_bytes[i], sqlite_magic[i])
    }

    // Add a post-backup row, then restore
    let (s_post_bk, _, _) = raw_http_request(
      port,
      "POST",
      "/api/payslips",
      headers=admin_hdr,
      body="{\"userId\":30,\"period\":\"2026-12\",\"gross\":100000,\"deduction\":0,\"status\":\"draft\"}",
    )
    assert_eq(s_post_bk, 201)

    let (s_rest, _, b_rest) = raw_http_request(
      port,
      "POST",
      "/api/backups/\{bk_name}",
      headers=admin_hdr,
    )
    assert_eq(s_rest, 200)
    assert_true(b_rest.contains("\"restored\":true"))
    // Post-backup 2026-12 row is gone after restore
    assert_true(app.store.get_payslip_by_user_period(30, "2026-12") is None)
    assert_true(app.store.get_payslip_by_user_period(20, "2026-09") is Some(_))

    // 10. Static SPA cache headers, pre-compression, 404 + no-store, and traversal guard
    let (s_html, h_html, b_html) = raw_http_request(port, "GET", "/apps/payslip/")
    assert_eq(s_html, 200)
    assert_eq(h_html.get("cache-control"), Some("no-cache"))
    assert_true(b_html.contains("Payslip SPA"))

    let (s_spa, h_spa, b_spa) = raw_http_request(port, "GET", "/apps/payslip/some/deep/route")
    assert_eq(s_spa, 200)
    assert_eq(h_spa.get("cache-control"), Some("no-cache"))
    assert_true(b_spa.contains("Payslip SPA"))

    let (s_asset, h_asset, b_asset) = raw_http_request(
      port,
      "GET",
      "/apps/payslip/assets/app-abc123.js",
    )
    assert_eq(s_asset, 200)
    assert_eq(
      h_asset.get("cache-control"),
      Some("public, max-age=31536000, immutable"),
    )
    assert_eq(h_asset.get("vary"), Some("Accept-Encoding"))
    assert_true(b_asset.contains("payslip-plain"))

    let (s_br, h_br, b_br) = raw_http_request(
      port,
      "GET",
      "/assets/app-abc123.js",
      headers=[("Accept-Encoding", "gzip, br")],
    )
    assert_eq(s_br, 200)
    assert_eq(h_br.get("content-encoding"), Some("br"))
    assert_eq(b_br, "BR_COMPRESSED_PAYLOAD")

    let (s_gz, h_gz, b_gz) = raw_http_request(
      port,
      "GET",
      "/assets/app-abc123.js",
      headers=[("Accept-Encoding", "gzip")],
    )
    assert_eq(s_gz, 200)
    assert_eq(h_gz.get("content-encoding"), Some("gzip"))
    assert_eq(b_gz, "GZ_COMPRESSED_PAYLOAD")

    // Missing asset MUST return 404 + Cache-Control: no-store
    let (s_miss1, h_miss1, _) = raw_http_request(
      port,
      "GET",
      "/apps/payslip/assets/does-not-exist.js",
    )
    assert_eq(s_miss1, 404)
    assert_eq(h_miss1.get("cache-control"), Some("no-store"))

    let (s_miss2, h_miss2, _) = raw_http_request(
      port,
      "GET",
      "/favicon.ico",
    )
    assert_eq(s_miss2, 404)
    assert_eq(h_miss2.get("cache-control"), Some("no-store"))

    // Path traversal blocked with 400 + no-store
    let (s_trav, h_trav, _) = raw_http_request(
      port,
      "GET",
      "/apps/payslip/%2e%2e/%2e%2e/etc/passwd",
    )
    assert_eq(s_trav, 400)
    assert_eq(h_trav.get("cache-control"), Some("no-store"))
  })
}

///|
async test "domain & jobs: scheduled issue cost-block/release, disputes, salary templates, and legacy notify template migration" {
  let dir = make_temp_dir("jobs")
  let db_path = "\{dir}/payslip.db"
  let config : @payslip_server.AppConfig = {
    data_dir: dir,
    db_path,
    static_dir: dir,
    dootask_server: "http://127.0.0.1:9",
    app_id: "payslip",
    app_secret: "",
    admin_user_ids: [10],
    skip_seed: true,
    version: "0.3.0-test",
    dev_bypass_auth: false,
  }
  let app = @payslip_server.AppState::init(config)
  defer app.close()
  app.set_notify_hook(Some(fn(_uid, _text) { true }))

  // 1. Legacy notify_template key migrates into issued custom mode
  app.store.set_setting(
    @payslip_server.SETTING_NOTIFY_TEMPLATE,
    Some("Legacy custom: {nickname} {net}"),
  )
  let (resolved_tpl, resolved_lang) = @payslip_server.resolve_notify_template(
    app.store,
    @payslip_server.NOTIFY_TYPE_ISSUED,
  )
  assert_eq(resolved_tpl, "Legacy custom: {nickname} {net}")
  assert_eq(resolved_lang, "zh")

  // 2. Salary templates CRUD
  let tpl = app.store.create_template(
    {
      name: "研发标准",
      items: [
        { label: "基本工资", item_type: "earning", default_amount: Some(1_000_000L) },
        { label: "社保", item_type: "deduction", default_amount: None },
      ],
    },
    10,
  )
  assert_eq(tpl.name, "研发标准")
  assert_eq(tpl.items.length(), 2)
  assert_eq(tpl.items[0].default_amount, Some(1_000_000L))
  assert_eq(tpl.items[1].default_amount, None)
  let tpls = app.store.list_templates()
  assert_eq(tpls.length(), 1)
  assert_true(app.store.delete_template(tpl.id))

  // 3. Scheduled payslip due in past: blocked by cost threshold, then issued when cap raised
  let _ = app.store.set_cost_config(
    true,
    Some(500_000L),
    false,
    None,
    false,
    None,
  )
  let sched = app.store.upsert_payslip(
    {
      user_id: 20,
      period: "2026-10",
      gross: 800_000L,
      deduction: 100_000L,
      items: [],
      remark: None,
    },
    10,
    status="scheduled",
    scheduled_at=Some("2020-01-01T00:00:00.000Z"),
  )
  assert_eq(sched.status, "scheduled")

  let (due1, issued1, _notified1, blocked1) = app.run_scheduled_issue()
  assert_eq(due1, 1)
  assert_eq(issued1, 0)
  assert_eq(blocked1, 1)
  let after_block = app.store.get_payslip(sched.id).unwrap()
  assert_eq(after_block.status, "scheduled")
  assert_eq(after_block.notify_status, Some("failed"))

  // Raise cost cap -> scheduled job now issues & notifies
  let _ = app.store.set_cost_config(
    true,
    Some(2_000_000L),
    false,
    None,
    false,
    None,
  )
  let (due2, issued2, notified2, blocked2) = app.run_scheduled_issue()
  assert_eq(due2, 1)
  assert_eq(issued2, 1)
  assert_eq(notified2, 1)
  assert_eq(blocked2, 0)
  let after_issue = app.store.get_payslip(sched.id).unwrap()
  assert_eq(after_issue.status, "issued")
  assert_eq(after_issue.notify_status, Some("sent"))

  // 4. Disputes create -> list -> reply & resolve
  let disp = app.store.create_dispute(sched.id, 20, "个税金额有疑问")
  assert_eq(disp.status, "open")
  assert_eq(app.store.count_open_disputes(), 1)
  let resolved = app.store.reply_dispute(disp.id, Some("已核实并修正"), true).unwrap()
  assert_eq(resolved.status, "resolved")
  assert_eq(resolved.admin_reply, Some("已核实并修正"))
  assert_eq(app.store.count_open_disputes(), 0)
}
