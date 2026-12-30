///|
/// Comprehensive unit & HTTP integration tests for DooTask CRM MoonBit 1.0 Native backend.

///|
fn minimal_rgba_png() -> Bytes {
  // Valid 1x1 RGBA PNG header + IHDR (color_type=6) + minimal IDAT + IEND
  Bytes::from_array([
    b'\x89', b'\x50', b'\x4E', b'\x47', b'\x0D', b'\x0A', b'\x1A', b'\x0A',
    b'\x00', b'\x00', b'\x00', b'\x0D', b'I', b'H', b'D', b'R',
    b'\x00', b'\x00', b'\x00', b'\x01', b'\x00', b'\x00', b'\x00', b'\x01',
    b'\x08', b'\x06', b'\x00', b'\x00', b'\x00', b'\x1F', b'\x15', b'\xC4',
    b'\x89', b'\x00', b'\x00', b'\x00', b'\x00', b'I', b'E', b'N', b'D',
    b'\xAE', b'\x42', b'\x60', b'\x82',
  ])
}

///|
fn minimal_pdf() -> Bytes {
  @utf8.encode("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n")
}

///|
async fn make_temp_dir(prefix : String) -> String {
  let tok = @plugin_kit.random_hex(6)
  let dir = "/tmp/crm_mbt_test_\{prefix}_\{tok}"
  @fs.mkdir(dir, permission=0o755, recursive=true, allow_exist=true)
  dir
}

///|
async fn cleanup_dir(dir : String) -> Unit {
  @async.protect_from_cancel(() => @fs.rmdir(dir, recursive=true) catch { _ => () })
}

///|
fn build_multipart_body(
  boundary : String,
  filename : String,
  content_type : String,
  data : Bytes,
  extra_fields~ : Array[(String, String)] = [],
) -> Bytes {
  let out : Array[Byte] = []
  let push_str = fn(s : String) {
    for b in @utf8.encode(s) {
      out.push(b)
    }
  }
  for pair in extra_fields {
    let (k, v) = pair
    push_str("--\{boundary}\r\n")
    push_str("Content-Disposition: form-data; name=\"\{k}\"\r\n\r\n")
    push_str("\{v}\r\n")
  }
  push_str("--\{boundary}\r\n")
  push_str(
    "Content-Disposition: form-data; name=\"file\"; filename=\"\{filename}\"\r\n",
  )
  push_str("Content-Type: \{content_type}\r\n\r\n")
  for b in data {
    out.push(b)
  }
  push_str("\r\n--\{boundary}--\r\n")
  Bytes::from_array(out)
}

///|
async fn http_req(
  port : Int32,
  meth : @http.RequestMethod,
  path : String,
  token~ : String? = None,
  json_body~ : Json? = None,
  raw_body~ : Bytes? = None,
  content_type~ : String? = None,
  extra_headers~ : Map[String, String] = Map([]),
) -> (@http.Response, Bytes) {
  let headers : Map[@http.CaseInsensitiveString, String] = Map([])
  for k, v in extra_headers {
    headers[@http.CaseInsensitiveString(k)] = v
  }
  if token is Some(t) {
    headers[@http.CaseInsensitiveString("Authorization")] = "Bearer \{t}"
  }
  let body_bytes : Bytes = match raw_body {
    Some(b) => {
      if content_type is Some(ct) {
        headers[@http.CaseInsensitiveString("Content-Type")] = ct
      }
      b
    }
    None =>
      match json_body {
        Some(j) => {
          headers[@http.CaseInsensitiveString("Content-Type")] = "application/json"
          @utf8.encode(j.stringify())
        }
        None => Bytes::from_array([])
      }
  }
  let url = "http://127.0.0.1:\{port}\{path}"
  let (resp, body) = match meth {
    @http.Get => @http.get(url, headers~)
    @http.Post => @http.post(url, body_bytes, headers~)
    @http.Put => @http.put(url, body_bytes, headers~)
    @http.Patch => {
      let client = @http.Client("http://127.0.0.1:\{port}")
      defer client.close()
      client.request(@http.Patch, path, extra_headers=headers)
      client.write(body_bytes)
      let r = client.end_request()
      let b = client.read_all()
      (r, b)
    }
    @http.Delete => {
      let client = @http.Client("http://127.0.0.1:\{port}")
      defer client.close()
      client.request(@http.Delete, path, extra_headers=headers)
      let r = client.end_request()
      let b = client.read_all()
      (r, b)
    }
    _ => @http.get(url, headers~)
  }
  (resp, body.binary())
}

///|
fn parse_json_bytes(b : Bytes) -> Json {
  let s = @utf8.decode(b) catch { _ => "" }
  @json.parse(s) catch { _ => Json::null() }
}

///|
fn obj_get(j : Json, key : String) -> Json {
  match j {
    Object(m) => m.get(key).unwrap_or(Json::null())
    _ => Json::null()
  }
}

///|
fn as_str(j : Json) -> String {
  match j {
    String(s) => s
    _ => ""
  }
}

///|
fn as_int(j : Json) -> Int32 {
  match j {
    Number(n, ..) => n.to_int()
    _ => 0
  }
}

///|
fn as_bool(j : Json) -> Bool {
  match j {
    True => true
    _ => false
  }
}

// ============================================================
// 1. HTML Sanitization Unit Tests
// ============================================================

///|
test "sanitize_follow_up_html allows safe TipTap markup and blocks XSS" {
  let safe_input = "<p>Hello <strong>World</strong> <em>italic</em> <a href=\"https://example.com/a?x=1&y=2\">link</a></p><ul><li>item</li></ul><img src=\"/apps/crm/api/uploads/123\" alt=\"pic\" data-transparent=\"true\">"
  let cleaned = sanitize_follow_up_html(safe_input)
  assert_true(cleaned.contains("<p>Hello <strong>World</strong>"))
  assert_true(
    cleaned.contains(
      "<a href=\"https://example.com/a?x=1&amp;y=2\" target=\"_blank\" rel=\"noopener noreferrer nofollow\">link</a>",
    ),
  )
  assert_true(cleaned.contains("data-transparent=\"true\""))

  // XSS vectors
  let xss = "<p onclick=\"alert(1)\">ok</p><script>alert('xss')</script><style>body{display:none}</style><svg onload=\"alert(2)\"><script>evil()</script></svg><iframe src=\"https://evil.com\"></iframe><a href=\"javascript:alert(3)\">bad</a><a href=\"&#106;avascript:alert(4)\">enc</a><img src=\"data:image/svg+xml,<svg/>\" onerror=\"alert(5)\">"
  let xss_clean = sanitize_follow_up_html(xss)
  assert_true(xss_clean.contains("<p>ok</p>"))
  assert_false(xss_clean.contains("script"))
  assert_false(xss_clean.contains("alert("))
  assert_false(xss_clean.contains("onclick"))
  assert_false(xss_clean.contains("onerror"))
  assert_false(xss_clean.contains("onload"))
  assert_false(xss_clean.contains("javascript:"))
  assert_false(xss_clean.contains("data:"))
  assert_false(xss_clean.contains("<svg"))
  assert_false(xss_clean.contains("<iframe"))
  assert_false(xss_clean.contains("<style"))

  // strip_tags for empty detection
  assert_eq(strip_tags("<p><br /></p>").trim().to_owned(), "")
  assert_eq(strip_tags("<p>你好&nbsp;CRM</p>").trim().to_owned(), "你好 CRM")
  assert_true(html_has_image("<p><img src=\"/apps/crm/api/uploads/a\" /></p>"))
  assert_false(html_has_image("<p>plain</p>"))
}

// ============================================================
// 2. ZIP Roundtrip & Legacy DB Upgrade Compatibility
// ============================================================

///|
test "zip build and parse roundtrip preserves STORE and DEFLATE entries" {
  let payload_a = @utf8.encode("{\"version\":1,\"uploads\":1}")
  let payload_b = @utf8.encode(
    "CRM SQLite mock payload repeated repeated repeated repeated repeated 1234567890",
  )
  let payload_c = minimal_rgba_png()
  let archive = build_zip([
    { name: "manifest.json", data: payload_a, compress: true },
    { name: "crm.db", data: payload_b, compress: true },
    { name: "uploads/test-uuid", data: payload_c, compress: false },
  ])
  let unpacked = parse_zip(archive)
  assert_eq(unpacked.get("manifest.json"), Some(payload_a))
  assert_eq(unpacked.get("crm.db"), Some(payload_b))
  assert_eq(unpacked.get("uploads/test-uuid"), Some(payload_c))
}

///|
async test "legacy SQLite DB without attachments/dialog_id upgrades seamlessly without data loss" {
  let dir = make_temp_dir("legacy")
  defer cleanup_dir(dir)
  let db_path = "\{dir}/crm.db"

  // Create a legacy v0.1.0 database missing follow_ups.attachments and task_links.dialog_id
  let raw = @sqlite3.Connection::open(db_path)
  let legacy_ddl =
    #|CREATE TABLE customers (
    #|  id INTEGER PRIMARY KEY AUTOINCREMENT,
    #|  name TEXT NOT NULL,
    #|  company TEXT,
    #|  status TEXT NOT NULL DEFAULT 'lead',
    #|  source TEXT,
    #|  tags TEXT,
    #|  note TEXT,
    #|  owner_id INTEGER NOT NULL,
    #|  next_follow_at TEXT,
    #|  created_by INTEGER NOT NULL,
    #|  created_at TEXT NOT NULL DEFAULT (datetime('now')),
    #|  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    #|);
    #|CREATE TABLE follow_ups (
    #|  id INTEGER PRIMARY KEY AUTOINCREMENT,
    #|  customer_id INTEGER NOT NULL,
    #|  opportunity_id INTEGER,
    #|  content TEXT NOT NULL,
    #|  follow_by INTEGER NOT NULL,
    #|  next_follow_at TEXT,
    #|  created_at TEXT NOT NULL DEFAULT (datetime('now'))
    #|);
    #|CREATE TABLE task_links (
    #|  id INTEGER PRIMARY KEY AUTOINCREMENT,
    #|  entity_type TEXT NOT NULL,
    #|  entity_id INTEGER NOT NULL,
    #|  task_id INTEGER NOT NULL,
    #|  title TEXT,
    #|  created_by INTEGER NOT NULL,
    #|  created_at TEXT NOT NULL DEFAULT (datetime('now')),
    #|  UNIQUE(entity_type, entity_id, task_id)
    #|);
    #|INSERT INTO customers (name, company, status, owner_id, created_by) VALUES ('存量老客户', '老公司', 'signed', 7, 7);
    #|INSERT INTO follow_ups (customer_id, content, follow_by) VALUES (1, '历史纯文本跟进', 7);
    #|INSERT INTO task_links (entity_type, entity_id, task_id, title, created_by) VALUES ('customer', 1, 99, '历史任务', 7);
  exec_sql(raw, legacy_ddl)
  raw.close()

  // Open via Store::open (in-place upgrade)
  let store = Store::open(db_path, seed_owner_id=1)
  defer store.close()

  // Existing customer preserved, demo seed did NOT overwrite or duplicate
  let admin : AuthUser = { user_id: 1, is_admin: true }
  let res = store.list_customers(admin)
  assert_eq(res.total, 1)
  assert_eq(res.items[0].name, "存量老客户")

  // Follow-up & task link readable with new columns migrated
  let fus = store.list_follow_ups(customer_id=Some(1))
  assert_eq(fus.length(), 1)
  assert_eq(fus[0].content, "历史纯文本跟进")
  assert_eq(fus[0].attachments.length(), 0)

  let tls = store.list_task_links("customer", 1)
  assert_eq(tls.length(), 1)
  assert_eq(tls[0].task_id, 99)
  assert_eq(tls[0].dialog_id, None)
}

// ============================================================
// 3. Full HTTP End-to-End Integration Suite
// ============================================================

///|
async test "end-to-end HTTP: auth, CRUD, changelog, uploads, backup/restore, reminders, static cache & 404" {
  let root = make_temp_dir("e2e")
  defer cleanup_dir(root)
  let data_dir = "\{root}/data"
  let uploads_dir = "\{data_dir}/uploads"
  let static_dir = "\{root}/public"
  @fs.mkdir(data_dir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(uploads_dir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir("\{static_dir}/assets", permission=0o755, recursive=true, allow_exist=true)

  // Seed static files including precompressed .br and .gz variants
  @fs.write_file("\{static_dir}/index.html", @utf8.encode("<html>CRM SPA</html>"))
  @fs.write_file("\{static_dir}/index.html.gz", @utf8.encode("GZIP_HTML_MOCK"))
  @fs.write_file("\{static_dir}/index.html.br", @utf8.encode("BR_HTML_MOCK"))
  @fs.write_file(
    "\{static_dir}/assets/app-abc123.js",
    @utf8.encode("console.log('crm');"),
  )
  @fs.write_file(
    "\{static_dir}/assets/app-abc123.js.br",
    @utf8.encode("BR_JS_MOCK"),
  )

  let cfg : AppConfig = {
    data_dir,
    db_path: "\{data_dir}/crm.db",
    uploads_dir,
    static_dir,
    dootask_server: "http://127.0.0.1:9",
    app_id: "crm",
    app_secret: "",
    admin_user_ids: [10], // Explicit admin list: ONLY user 10 is CRM admin!
    version: "0.3.0-test",
    dev_bypass_auth: false,
    skip_seed: true,
  }
  let app = AppState::init(cfg)
  defer app.close()

  // Auth hook:
  // - tok-admin => userid 10, identity [] (admin via CRM_ADMIN_USER_IDS)
  // - tok-sysadmin => userid 20, identity ["admin"] (NOT CRM admin because CRM_ADMIN_USER_IDS=[10]!)
  // - tok-user => userid 30, identity []
  app.set_auth_hook(
    Some(fn(tok) {
      match tok {
        Some("tok-admin") => Some((10, []))
        Some("tok-sysadmin") => Some((20, ["admin"]))
        Some("tok-user") => Some((30, []))
        _ => None
      }
    }),
  )

  let sent_msgs : Array[(Int32, String)] = []
  app.set_send_msg_hook(
    Some(fn(did, text) {
      sent_msgs.push((did, text))
      true
    }),
  )
  app.set_add_bot_hook(
    Some(fn(task_id, _tok) {
      if task_id == 403 {
        NoPermission("无权把机器人加入该任务（需要是任务成员）")
      } else {
        Ok(Some(500 + task_id))
      }
    }),
  )
  app.set_verify_bot_hook(
    Some(fn(tok) {
      if tok == "valid-bot-tok" {
        Some((999, "CRM测试机器人"))
      } else {
        None
      }
    }),
  )

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"))
  defer srv.close()
  let port = srv.addr.port()

  @async.with_task_group(group => {
    group.spawn_bg(() => app.serve(srv), no_wait=true)

    // --- A. Ping & Auth rules ---
    let (r_ping, b_ping) = http_req(port, @http.Get, "/apps/crm/api/ping")
    assert_eq(r_ping.code, 200)
    let j_ping = parse_json_bytes(b_ping)
    assert_eq(as_bool(obj_get(j_ping, "ok")), true)
    assert_eq(as_str(obj_get(j_ping, "app")), "crm")
    assert_eq(as_str(obj_get(j_ping, "version")), "0.3.0-test")

    // Unauthenticated /me returns userId=0, isAdmin=false
    let (r_me0, b_me0) = http_req(port, @http.Get, "/apps/crm/api/me")
    assert_eq(r_me0.code, 200)
    let j_me0 = obj_get(parse_json_bytes(b_me0), "data")
    assert_eq(as_int(obj_get(j_me0, "userId")), 0)
    assert_eq(as_bool(obj_get(j_me0, "isAdmin")), false)

    // Explicit CRM_ADMIN_USER_IDS overrides DooTask system admin
    let (_, b_me_sys) = http_req(
      port,
      @http.Get,
      "/apps/crm/api/me",
      token=Some("tok-sysadmin"),
    )
    assert_eq(as_bool(obj_get(obj_get(parse_json_bytes(b_me_sys), "data"), "isAdmin")), false)

    let (_, b_me_adm) = http_req(
      port,
      @http.Get,
      "/apps/crm/api/me",
      token=Some("tok-admin"),
    )
    assert_eq(as_bool(obj_get(obj_get(parse_json_bytes(b_me_adm), "data"), "isAdmin")), true)

    // Unauthenticated requests to ALL business read/write & admin APIs MUST return 401 {"error":"未登录"}
    let (r_unauth_post_c, b_unauth_post_c) = http_req(
      port,
      @http.Post,
      "/apps/crm/api/customers",
      json_body=Some(
        Json::object(
          Map([
            ("name", Json::string("匿名注入客户")),
            ("owner_id", Json::number(10.0)),
          ]),
        ),
      ),
    )
    assert_eq(r_unauth_post_c.code, 401)
    assert_eq(as_str(obj_get(parse_json_bytes(b_unauth_post_c), "error")), "未登录")
    // Verify nothing was inserted into DB
    assert_eq(
      app.store.list_customers({ user_id: 10, is_admin: true }).total,
      0,
    )

    let (r_unauth_get_c, b_unauth_get_c) = http_req(
      port,
      @http.Get,
      "/apps/crm/api/customers",
    )
    assert_eq(r_unauth_get_c.code, 401)
    assert_eq(as_str(obj_get(parse_json_bytes(b_unauth_get_c), "error")), "未登录")

    let (r_unauth_opps, _) = http_req(
      port,
      @http.Get,
      "/apps/crm/api/opportunities",
    )
    assert_eq(r_unauth_opps.code, 401)

    let (r_unauth_my, _) = http_req(
      port,
      @http.Get,
      "/apps/crm/api/my/follow-ups",
    )
    assert_eq(r_unauth_my.code, 401)

    let (r_unauth_opts, b_unauth_opts) = http_req(
      port,
      @http.Get,
      "/apps/crm/api/options",
    )
    assert_eq(r_unauth_opts.code, 401)
    assert_eq(as_str(obj_get(parse_json_bytes(b_unauth_opts), "error")), "未登录")

    let (r_unauth_users, b_unauth_users) = http_req(
      port,
      @http.Get,
      "/apps/crm/api/users?ids=1,10",
    )
    assert_eq(r_unauth_users.code, 401)
    assert_eq(as_str(obj_get(parse_json_bytes(b_unauth_users), "error")), "未登录")

    let (r_unauth_proj, _) = http_req(
      port,
      @http.Get,
      "/apps/crm/api/dootask/projects",
    )
    assert_eq(r_unauth_proj.code, 401)

    let (r_unauth_adm, _) = http_req(
      port,
      @http.Get,
      "/apps/crm/api/admin/settings",
    )
    assert_eq(r_unauth_adm.code, 401)

    let (r_unauth_ct, _) = http_req(
      port,
      @http.Post,
      "/apps/crm/api/contacts",
      json_body=Some(
        Json::object(
          Map([("customer_id", Json::number(1.0)), ("name", Json::string("x"))]),
        ),
      ),
    )
    assert_eq(r_unauth_ct.code, 401)

    let (r_unauth_opp_post, _) = http_req(
      port,
      @http.Post,
      "/apps/crm/api/opportunities",
      json_body=Some(
        Json::object(
          Map([("customer_id", Json::number(1.0)), ("title", Json::string("x"))]),
        ),
      ),
    )
    assert_eq(r_unauth_opp_post.code, 401)

    let (r_unauth_fu_post, _) = http_req(
      port,
      @http.Post,
      "/apps/crm/api/follow-ups",
      json_body=Some(
        Json::object(
          Map([("customer_id", Json::number(1.0)), ("content", Json::string("x"))]),
        ),
      ),
    )
    assert_eq(r_unauth_fu_post.code, 401)

    let (r_unauth_tl_post, _) = http_req(
      port,
      @http.Post,
      "/apps/crm/api/task-links",
      json_body=Some(
        Json::object(
          Map([
            ("entity_type", Json::string("customer")),
            ("entity_id", Json::number(1.0)),
            ("task_id", Json::number(1.0)),
          ]),
        ),
      ),
    )
    assert_eq(r_unauth_tl_post.code, 401)

    let (r_unauth_patch, _) = http_req(
      port,
      @http.Patch,
      "/apps/crm/api/customers/1",
      json_body=Some(Json::object(Map([("name", Json::string("hacked"))]))),
    )
    assert_eq(r_unauth_patch.code, 401)

    let (r_unauth_del, _) = http_req(
      port,
      @http.Delete,
      "/apps/crm/api/customers/1",
    )
    assert_eq(r_unauth_del.code, 401)

    let (r_unauth_bk, _) = http_req(
      port,
      @http.Post,
      "/apps/crm/api/admin/backups",
    )
    assert_eq(r_unauth_bk.code, 401)

    let (r_unauth_rem, _) = http_req(
      port,
      @http.Post,
      "/apps/crm/api/admin/run-reminder",
    )
    assert_eq(r_unauth_rem.code, 401)

    // Invalid short-link download returns 404 (not 401)
    let (r_bad_dl, _) = http_req(
      port,
      @http.Get,
      "/apps/crm/api/downloads/invalid-token",
    )
    assert_eq(r_bad_dl.code, 404)

    // Authenticated requests to read endpoints succeed (200)
    let (r_auth_opts, _) = http_req(
      port,
      @http.Get,
      "/apps/crm/api/options",
      token=Some("tok-user"),
    )
    assert_eq(r_auth_opts.code, 200)

    let (r_auth_users, _) = http_req(
      port,
      @http.Get,
      "/apps/crm/api/users?ids=30",
      token=Some("tok-user"),
    )
    assert_eq(r_auth_users.code, 200)

    // Authenticated non-admin blocked from admin endpoints -> 403
    let (r_adm_deny, _) = http_req(
      port,
      @http.Get,
      "/apps/crm/api/admin/settings",
      token=Some("tok-user"),
    )
    assert_eq(r_adm_deny.code, 403)

    // --- B. Customers + Contacts + Opportunities + TaskLinks + FollowUps + Changelog ---
    // Non-admin (user 30) passing someone else's owner_id on POST /customers MUST be forced to user 30
    let (r_c1, b_c1) = http_req(
      port,
      @http.Post,
      "/apps/crm/api/customers",
      token=Some("tok-user"),
      json_body=Some(
        Json::object(
          Map([
            ("name", Json::string("张总")),
            ("company", Json::string("星辰科技")),
            ("status", Json::string("lead")),
            ("tags", Json::string("VIP")),
            ("owner_id", Json::number(20.0)),
          ]),
        ),
      ),
    )
    assert_eq(r_c1.code, 201)
    let j_c1 = obj_get(parse_json_bytes(b_c1), "data")
    let c1_id = as_int(obj_get(j_c1, "id"))
    assert_true(c1_id > 0)
    assert_eq(as_int(obj_get(j_c1, "owner_id")), 30)

    // Non-admin attempting to transfer customer owner_id to another user via PATCH -> 403
    let (r_c1_owner_deny, _) = http_req(
      port,
      @http.Patch,
      "/apps/crm/api/customers/\{c1_id}",
      token=Some("tok-user"),
      json_body=Some(Json::object(Map([("owner_id", Json::number(20.0))]))),
    )
    assert_eq(r_c1_owner_deny.code, 403)
    assert_eq(app.store.get_customer(c1_id).unwrap().owner_id, 30)

    // Admin CAN transfer customer owner_id to another user and back
    let (r_c1_owner_adm, b_c1_owner_adm) = http_req(
      port,
      @http.Patch,
      "/apps/crm/api/customers/\{c1_id}",
      token=Some("tok-admin"),
      json_body=Some(Json::object(Map([("owner_id", Json::number(20.0))]))),
    )
    assert_eq(r_c1_owner_adm.code, 200)
    assert_eq(
      as_int(obj_get(obj_get(parse_json_bytes(b_c1_owner_adm), "data"), "owner_id")),
      20,
    )
    let (r_c1_owner_back, _) = http_req(
      port,
      @http.Patch,
      "/apps/crm/api/customers/\{c1_id}",
      token=Some("tok-admin"),
      json_body=Some(Json::object(Map([("owner_id", Json::number(30.0))]))),
    )
    assert_eq(r_c1_owner_back.code, 200)

    // Another non-admin (user 20) cannot access user 30's customer -> 403
    let (r_c1_deny, _) = http_req(
      port,
      @http.Get,
      "/apps/crm/api/customers/\{c1_id}",
      token=Some("tok-sysadmin"),
    )
    assert_eq(r_c1_deny.code, 403)

    // Admin (user 10) CAN access user 30's customer -> 200
    let (r_c1_adm, _) = http_req(
      port,
      @http.Get,
      "/apps/crm/api/customers/\{c1_id}",
      token=Some("tok-admin"),
    )
    assert_eq(r_c1_adm.code, 200)

    // Link a task (task_id=10 -> dialog_id=510)
    let (r_tl, b_tl) = http_req(
      port,
      @http.Post,
      "/apps/crm/api/task-links",
      token=Some("tok-user"),
      json_body=Some(
        Json::object(
          Map([
            ("entity_type", Json::string("customer")),
            ("entity_id", Json::number(c1_id.to_double())),
            ("task_id", Json::number(10.0)),
            ("title", Json::string("客户跟进任务")),
          ]),
        ),
      ),
    )
    assert_eq(r_tl.code, 201)
    assert_eq(as_int(obj_get(obj_get(parse_json_bytes(b_tl), "data"), "dialog_id")), 510)
    assert_true(sent_msgs.length() >= 1)

    // Task link with no_permission -> 400
    let (r_tl_deny, _) = http_req(
      port,
      @http.Post,
      "/apps/crm/api/task-links",
      token=Some("tok-user"),
      json_body=Some(
        Json::object(
          Map([
            ("entity_type", Json::string("customer")),
            ("entity_id", Json::number(c1_id.to_double())),
            ("task_id", Json::number(403.0)),
          ]),
        ),
      ),
    )
    assert_eq(r_tl_deny.code, 400)

    // PATCH customer status -> creates changelog follow-up & sends task chat notification
    let msg_before = sent_msgs.length()
    let today = app.store.db_local_date(offset_days=0)
    let (r_patch, _) = http_req(
      port,
      @http.Patch,
      "/apps/crm/api/customers/\{c1_id}",
      token=Some("tok-user"),
      json_body=Some(
        Json::object(
          Map([
            ("status", Json::string("following")),
            ("next_follow_at", Json::string(today)),
          ]),
        ),
      ),
    )
    assert_eq(r_patch.code, 200)
    assert_true(sent_msgs.length() > msg_before)

    // List customers with detail=1&counts=1
    let (r_clist, b_clist) = http_req(
      port,
      @http.Get,
      "/apps/crm/api/customers?detail=1&counts=1&page=1&pageSize=10",
      token=Some("tok-user"),
    )
    assert_eq(r_clist.code, 200)
    let j_clist = obj_get(parse_json_bytes(b_clist), "data")
    assert_eq(as_int(obj_get(j_clist, "total")), 1)
    assert_eq(as_int(obj_get(obj_get(j_clist, "statusCounts"), "following")), 1)

    // Contacts CRUD + is_primary toggle
    let (r_ct1, b_ct1) = http_req(
      port,
      @http.Post,
      "/apps/crm/api/contacts",
      token=Some("tok-user"),
      json_body=Some(
        Json::object(
          Map([
            ("customer_id", Json::number(c1_id.to_double())),
            ("name", Json::string("联系人甲")),
            ("is_primary", Json::boolean(true)),
          ]),
        ),
      ),
    )
    assert_eq(r_ct1.code, 201)
    let ct1_id = as_int(obj_get(obj_get(parse_json_bytes(b_ct1), "data"), "id"))

    let (r_ct2, _) = http_req(
      port,
      @http.Post,
      "/apps/crm/api/contacts",
      token=Some("tok-user"),
      json_body=Some(
        Json::object(
          Map([
            ("customer_id", Json::number(c1_id.to_double())),
            ("name", Json::string("联系人乙")),
            ("is_primary", Json::boolean(true)),
          ]),
        ),
      ),
    )
    assert_eq(r_ct2.code, 201)
    // First contact should no longer be primary
    assert_eq(app.store.get_contact(ct1_id).unwrap().is_primary, 0)

    // Opportunity CRUD + owner_id boundary + Follow-up with HTML sanitization
    // Non-admin (user 30) passing someone else's owner_id on POST /opportunities MUST be forced to user 30
    let (r_opp, b_opp) = http_req(
      port,
      @http.Post,
      "/apps/crm/api/opportunities",
      token=Some("tok-user"),
      json_body=Some(
        Json::object(
          Map([
            ("customer_id", Json::number(c1_id.to_double())),
            ("title", Json::string("年度大单")),
            ("amount", Json::number(50000.0)),
            ("owner_id", Json::number(20.0)),
          ]),
        ),
      ),
    )
    assert_eq(r_opp.code, 201)
    let j_opp = obj_get(parse_json_bytes(b_opp), "data")
    let opp_id = as_int(obj_get(j_opp, "id"))
    assert_eq(as_int(obj_get(j_opp, "owner_id")), 30)

    // Non-admin attempting to transfer opportunity owner_id to another user via PATCH -> 403
    let (r_opp_owner_deny, _) = http_req(
      port,
      @http.Patch,
      "/apps/crm/api/opportunities/\{opp_id}",
      token=Some("tok-user"),
      json_body=Some(Json::object(Map([("owner_id", Json::number(20.0))]))),
    )
    assert_eq(r_opp_owner_deny.code, 403)
    assert_eq(app.store.get_opportunity(opp_id).unwrap().owner_id, 30)

    // Admin CAN create a customer assigned to another owner_id
    let (r_adm_c, b_adm_c) = http_req(
      port,
      @http.Post,
      "/apps/crm/api/customers",
      token=Some("tok-admin"),
      json_body=Some(
        Json::object(
          Map([
            ("name", Json::string("管理员指派客户")),
            ("owner_id", Json::number(20.0)),
          ]),
        ),
      ),
    )
    assert_eq(r_adm_c.code, 201)
    let adm_c_data = obj_get(parse_json_bytes(b_adm_c), "data")
    assert_eq(as_int(obj_get(adm_c_data, "owner_id")), 20)
    let _ = http_req(
      port,
      @http.Delete,
      "/apps/crm/api/customers/\{as_int(obj_get(adm_c_data, "id"))}",
      token=Some("tok-admin"),
    )

    // Empty HTML follow-up rejected
    let (r_fu_empty, _) = http_req(
      port,
      @http.Post,
      "/apps/crm/api/follow-ups",
      token=Some("tok-user"),
      json_body=Some(
        Json::object(
          Map([
            ("customer_id", Json::number(c1_id.to_double())),
            ("content", Json::string("<p><br></p>")),
          ]),
        ),
      ),
    )
    assert_eq(r_fu_empty.code, 400)

    // Rich HTML follow-up sanitized on save
    let (r_fu, b_fu) = http_req(
      port,
      @http.Post,
      "/apps/crm/api/follow-ups",
      token=Some("tok-user"),
      json_body=Some(
        Json::object(
          Map([
            ("customer_id", Json::number(c1_id.to_double())),
            ("opportunity_id", Json::number(opp_id.to_double())),
            ("content", Json::string("<p>有效跟进<script>evil()</script></p>")),
            ("next_follow_at", Json::string(today)),
          ]),
        ),
      ),
    )
    assert_eq(r_fu.code, 201)
    let saved_fu_content = as_str(
      obj_get(obj_get(parse_json_bytes(b_fu), "data"), "content"),
    )
    assert_true(saved_fu_content.contains("有效跟进"))
    assert_false(saved_fu_content.contains("script"))

    // --- C. Uploads: allowlist, magic check, XSS rejection, inline & download serving ---
    let boundary = "----CrmTestBoundary123"
    // Unauthenticated upload -> 401
    let png_body = build_multipart_body(
      boundary,
      "logo.png",
      "image/png",
      minimal_rgba_png(),
    )
    let (r_up0, b_up0) = http_req(
      port,
      @http.Post,
      "/apps/crm/api/uploads",
      raw_body=Some(png_body),
      content_type=Some("multipart/form-data; boundary=\{boundary}"),
    )
    assert_eq(r_up0.code, 401)
    assert_eq(as_str(obj_get(parse_json_bytes(b_up0), "error")), "未登录")

    // Dangerous SVG rejected -> 400
    let svg_body = build_multipart_body(
      boundary,
      "evil.svg",
      "image/svg+xml",
      @utf8.encode("<svg onload=alert(1)></svg>"),
    )
    let (r_up_svg, _) = http_req(
      port,
      @http.Post,
      "/apps/crm/api/uploads",
      token=Some("tok-user"),
      raw_body=Some(svg_body),
      content_type=Some("multipart/form-data; boundary=\{boundary}"),
    )
    assert_eq(r_up_svg.code, 400)

    // Fake PNG magic rejected -> 400
    let fake_png = build_multipart_body(
      boundary,
      "fake.png",
      "image/png",
      @utf8.encode("NOT A REAL PNG"),
    )
    let (r_up_fake, _) = http_req(
      port,
      @http.Post,
      "/apps/crm/api/uploads",
      token=Some("tok-user"),
      raw_body=Some(fake_png),
      content_type=Some("multipart/form-data; boundary=\{boundary}"),
    )
    assert_eq(r_up_fake.code, 400)

    // Valid RGBA PNG accepted with transparent=true
    let (r_up_ok, b_up_ok) = http_req(
      port,
      @http.Post,
      "/apps/crm/api/uploads",
      token=Some("tok-user"),
      raw_body=Some(png_body),
      content_type=Some("multipart/form-data; boundary=\{boundary}"),
    )
    assert_eq(r_up_ok.code, 201)
    let j_up = obj_get(parse_json_bytes(b_up_ok), "data")
    let up_url = as_str(obj_get(j_up, "url"))
    assert_true(up_url.has_prefix("/apps/crm/api/uploads/"))
    assert_eq(as_bool(obj_get(j_up, "transparent")), true)

    // GET uploaded PNG inline
    let (r_get_img, b_get_img) = http_req(port, @http.Get, up_url)
    assert_eq(r_get_img.code, 200)
    assert_eq(b_get_img, minimal_rgba_png())
    assert_eq(r_get_img.headers.get("content-type"), Some("image/png"))
    assert_eq(r_get_img.headers.get("x-content-type-options"), Some("nosniff"))
    assert_eq(
      r_get_img.headers.get("cache-control"),
      Some("public, max-age=31536000, immutable"),
    )

    // Valid PDF accepted and served as attachment
    let pdf_body = build_multipart_body(
      boundary,
      "quote.pdf",
      "application/pdf",
      minimal_pdf(),
    )
    let (r_up_pdf, b_up_pdf) = http_req(
      port,
      @http.Post,
      "/apps/crm/api/uploads",
      token=Some("tok-user"),
      raw_body=Some(pdf_body),
      content_type=Some("multipart/form-data; boundary=\{boundary}"),
    )
    assert_eq(r_up_pdf.code, 201)
    let pdf_url = as_str(obj_get(obj_get(parse_json_bytes(b_up_pdf), "data"), "url"))
    let (r_get_pdf, _) = http_req(port, @http.Get, "\{pdf_url}?name=quote.pdf")
    assert_eq(r_get_pdf.code, 200)
    assert_eq(
      r_get_pdf.headers.get("content-type"),
      Some("application/octet-stream"),
    )
    assert_true(
      r_get_pdf.headers
        .get("content-disposition")
        .unwrap_or("")
        .contains("attachment"),
    )

    // --- D. Admin Options, Settings & Manual Reminder ---
    let (r_opt_new, b_opt_new) = http_req(
      port,
      @http.Post,
      "/apps/crm/api/admin/options/customer_status",
      token=Some("tok-admin"),
      json_body=Some(
        Json::object(
          Map([("label", Json::string("重点跟进")), ("tone", Json::string("cyan"))]),
        ),
      ),
    )
    assert_eq(r_opt_new.code, 201)
    let new_opt_id = as_int(obj_get(obj_get(parse_json_bytes(b_opt_new), "data"), "id"))
    let (r_opt_del, _) = http_req(
      port,
      @http.Delete,
      "/apps/crm/api/admin/options/customer_status/\{new_opt_id}",
      token=Some("tok-admin"),
    )
    assert_eq(r_opt_del.code, 200)

    // Settings PUT
    let (r_set, b_set) = http_req(
      port,
      @http.Put,
      "/apps/crm/api/admin/settings",
      token=Some("tok-admin"),
      json_body=Some(
        Json::object(
          Map([
            ("bot_token", Json::string("valid-bot-tok")),
            ("notify_enabled", Json::boolean(true)),
          ]),
        ),
      ),
    )
    assert_eq(r_set.code, 200)
    let j_set = obj_get(parse_json_bytes(b_set), "data")
    assert_eq(as_bool(obj_get(j_set, "bot_configured")), true)
    assert_eq(as_int(obj_get(j_set, "bot_userid")), 999)

    // Run follow-up reminder manually -> today's customer due reminder fires
    let (r_rem, b_rem) = http_req(
      port,
      @http.Post,
      "/apps/crm/api/admin/run-reminder",
      token=Some("tok-admin"),
    )
    assert_eq(r_rem.code, 200)
    let j_rem = obj_get(parse_json_bytes(b_rem), "data")
    assert_eq(as_bool(obj_get(j_rem, "skipped")), false)
    assert_true(as_int(obj_get(j_rem, "due")) >= 1)

    // --- E. Backup (ZIP + Short-link Download) & Restore ---
    let (r_bk_create, b_bk_create) = http_req(
      port,
      @http.Post,
      "/apps/crm/api/admin/backups",
      token=Some("tok-admin"),
    )
    assert_eq(r_bk_create.code, 200)
    let bk_name = as_str(obj_get(obj_get(parse_json_bytes(b_bk_create), "data"), "name"))
    assert_true(bk_name.has_prefix("crm-") && bk_name.has_suffix(".zip"))

    // Download via short link
    let (r_bk_dl_url, b_bk_dl_url) = http_req(
      port,
      @http.Get,
      "/apps/crm/api/admin/backups/\{bk_name}",
      token=Some("tok-admin"),
    )
    assert_eq(r_bk_dl_url.code, 200)
    let dl_url = as_str(obj_get(obj_get(parse_json_bytes(b_bk_dl_url), "data"), "url"))
    assert_true(dl_url.has_prefix("/apps/crm/api/downloads/"))

    let (r_dl, b_dl) = http_req(port, @http.Get, dl_url)
    assert_eq(r_dl.code, 200)
    assert_eq(r_dl.headers.get("content-type"), Some("application/zip"))
    let unpacked_bk = parse_zip(b_dl)
    assert_true(unpacked_bk.contains("manifest.json"))
    assert_true(unpacked_bk.contains("crm.db"))
    let stored_uuid = up_url[UPLOAD_URL_PREFIX.length():].to_owned()
    assert_eq(unpacked_bk.get("uploads/\{stored_uuid}"), Some(minimal_rgba_png()))

    // Mutate state: delete customer & remove upload file
    let (r_del_c, _) = http_req(
      port,
      @http.Delete,
      "/apps/crm/api/customers/\{c1_id}",
      token=Some("tok-admin"),
    )
    assert_eq(r_del_c.code, 200)
    @fs.remove("\{uploads_dir}/\{stored_uuid}")
    assert_eq(app.store.get_customer(c1_id), None)

    // Restore from ZIP backup -> customer & upload both come back!
    let (r_rest, b_rest) = http_req(
      port,
      @http.Post,
      "/apps/crm/api/admin/backups/\{bk_name}",
      token=Some("tok-admin"),
    )
    assert_eq(r_rest.code, 200)
    assert_eq(as_bool(obj_get(obj_get(parse_json_bytes(b_rest), "data"), "restored")), true)
    assert_eq(app.store.get_customer(c1_id).unwrap().name, "张总")
    let (r_rest_img, b_rest_img) = http_req(port, @http.Get, up_url)
    assert_eq(r_rest_img.code, 200)
    assert_eq(b_rest_img, minimal_rgba_png())

    // Delete backup
    let (r_bk_del, _) = http_req(
      port,
      @http.Delete,
      "/apps/crm/api/admin/backups/\{bk_name}",
      token=Some("tok-admin"),
    )
    assert_eq(r_bk_del.code, 200)

    // Legacy standalone .db backup restore compatibility
    let legacy_bk_name = "crm-20260101-120000.db"
    let legacy_bk_path = "\{data_dir}/backups/\{legacy_bk_name}"
    app.store.backup_to(legacy_bk_path)
    let _ = app.store.delete_customer(c1_id)
    assert_eq(app.store.get_customer(c1_id), None)
    let (r_leg_rest, _) = http_req(
      port,
      @http.Post,
      "/apps/crm/api/admin/backups/\{legacy_bk_name}",
      token=Some("tok-admin"),
    )
    assert_eq(r_leg_rest.code, 200)
    assert_eq(app.store.get_customer(c1_id).unwrap().name, "张总")
    let _ = delete_backup(data_dir, legacy_bk_name)

    // Path traversal backup rejection
    let (r_bk_trav, _) = http_req(
      port,
      @http.Get,
      "/apps/crm/api/admin/backups/..%2Fcrm.db",
      token=Some("tok-admin"),
    )
    assert_eq(r_bk_trav.code, 404)

    // --- F. Static SPA, Precompressed .br/.gz, Cache-Control & 404 + no-store ---
    // HTML root & SPA fallback -> no-cache + Vary + br negotiation
    let (r_html, b_html) = http_req(
      port,
      @http.Get,
      "/apps/crm/",
      extra_headers=Map([("Accept-Encoding", "br, gzip")]),
    )
    assert_eq(r_html.code, 200)
    assert_eq(r_html.headers.get("cache-control"), Some("no-cache"))
    assert_eq(r_html.headers.get("content-encoding"), Some("br"))
    assert_eq(r_html.headers.get("vary"), Some("Accept-Encoding"))
    assert_eq(@utf8.decode(b_html), "BR_HTML_MOCK")

    // SPA deep route fallback with gzip
    let (r_spa, b_spa) = http_req(
      port,
      @http.Get,
      "/apps/crm/customers/999",
      extra_headers=Map([("Accept-Encoding", "gzip")]),
    )
    assert_eq(r_spa.code, 200)
    assert_eq(r_spa.headers.get("cache-control"), Some("no-cache"))
    assert_eq(r_spa.headers.get("content-encoding"), Some("gzip"))
    assert_eq(@utf8.decode(b_spa), "GZIP_HTML_MOCK")

    // Fingerprinted asset via /assets/* AND /apps/crm/assets/* -> immutable
    let (r_asset1, b_asset1) = http_req(
      port,
      @http.Get,
      "/assets/app-abc123.js",
      extra_headers=Map([("Accept-Encoding", "br")]),
    )
    assert_eq(r_asset1.code, 200)
    assert_eq(
      r_asset1.headers.get("cache-control"),
      Some("public, max-age=31536000, immutable"),
    )
    assert_eq(r_asset1.headers.get("content-encoding"), Some("br"))
    assert_eq(@utf8.decode(b_asset1), "BR_JS_MOCK")

    let (r_asset2, _) = http_req(
      port,
      @http.Get,
      "/apps/crm/assets/app-abc123.js",
    )
    assert_eq(r_asset2.code, 200)
    assert_eq(
      r_asset2.headers.get("cache-control"),
      Some("public, max-age=31536000, immutable"),
    )

    // Missing static assets -> 404 + Cache-Control: no-store (never fallback to HTML)
    let (r_miss1, _) = http_req(port, @http.Get, "/assets/does-not-exist.js")
    assert_eq(r_miss1.code, 404)
    assert_eq(r_miss1.headers.get("cache-control"), Some("no-store"))

    let (r_miss2, _) = http_req(port, @http.Get, "/apps/crm/assets/nope.css")
    assert_eq(r_miss2.code, 404)
    assert_eq(r_miss2.headers.get("cache-control"), Some("no-store"))

    let (r_miss3, _) = http_req(port, @http.Get, "/apps/crm/missing-icon.png")
    assert_eq(r_miss3.code, 404)
    assert_eq(r_miss3.headers.get("cache-control"), Some("no-store"))

    // Path traversal -> 400 + no-store
    let (r_trav, _) = http_req(port, @http.Get, "/apps/crm/%2e%2e/secret.txt")
    assert_eq(r_trav.code, 400)
    assert_eq(r_trav.headers.get("cache-control"), Some("no-store"))
  })
}

///|
test "admin rules, avatar normalization, attachment sanitization, and backup name validation" {
  // When CRM_ADMIN_USER_IDS is empty, falls back to DooTask system admin identity
  assert_eq(is_crm_admin([], 5, ["admin"]), true)
  assert_eq(is_crm_admin([], 5, ["user"]), false)
  // When CRM_ADMIN_USER_IDS is non-empty, ONLY listed IDs are admins
  assert_eq(is_crm_admin([1, 2], 2, []), true)
  assert_eq(is_crm_admin([1, 2], 5, ["admin"]), false)

  // Avatar normalization
  assert_eq(
    normalize_avatar("{{RemoteURL}}/uploads/a.png"),
    Some("/uploads/a.png"),
  )
  assert_eq(
    normalize_avatar("http://nginx/uploads/b.png"),
    Some("/uploads/b.png"),
  )
  assert_eq(
    normalize_avatar("https://cdn.example.com/u.png"),
    Some("https://cdn.example.com/u.png"),
  )
  assert_eq(normalize_avatar("  "), None)

  // Attachment sanitization blocks external URLs and traversal
  let raw_atts = Json::array([
    Json::object(
      Map([
        ("name", Json::string("ok.pdf")),
        (
          "url",
          Json::string(
            "/apps/crm/api/uploads/11111111-2222-4333-8444-555555555555",
          ),
        ),
        ("size", Json::number(1024.0)),
        ("mime", Json::string("application/pdf")),
      ]),
    ),
    Json::object(
      Map([
        ("name", Json::string("evil.pdf")),
        ("url", Json::string("https://evil.com/steal.pdf")),
        ("size", Json::number(10.0)),
        ("mime", Json::string("application/pdf")),
      ]),
    ),
    Json::object(
      Map([
        ("name", Json::string("trav.pdf")),
        ("url", Json::string("/apps/crm/api/uploads/../../etc/passwd")),
        ("size", Json::number(10.0)),
        ("mime", Json::string("application/pdf")),
      ]),
    ),
  ])
  let safe_atts = sanitize_attachments(Some(raw_atts))
  assert_eq(safe_atts.length(), 1)
  assert_eq(safe_atts[0].name, "ok.pdf")

  // Backup filename regex validation
  assert_true(is_valid_backup_name("crm-20261227-093000.zip"))
  assert_true(is_valid_backup_name("crm-20261227-093000-2.zip"))
  assert_true(is_valid_backup_name("crm-20261227-093000.db"))
  assert_false(is_valid_backup_name("../crm-20261227-093000.zip"))
  assert_false(is_valid_backup_name("crm-20261227-093000.tar.gz"))
  assert_false(is_valid_backup_name("other.zip"))
}

///|
async test "unified-search: auth, multi-entity hits, owner visibility, pagination, i18n, contract" {
  let root = make_temp_dir("search")
  defer cleanup_dir(root)
  let data_dir = "\{root}/data"
  let uploads_dir = "\{data_dir}/uploads"
  let static_dir = "\{root}/public"
  @fs.mkdir(data_dir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(uploads_dir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(static_dir, permission=0o755, recursive=true, allow_exist=true)

  let cfg : AppConfig = {
    data_dir,
    db_path: "\{data_dir}/crm.db",
    uploads_dir,
    static_dir,
    dootask_server: "http://127.0.0.1:9",
    app_id: "crm",
    app_secret: "",
    admin_user_ids: [10],
    version: "0.3.0-test",
    dev_bypass_auth: false,
    skip_seed: true,
  }
  let app = AppState::init(cfg)
  defer app.close()
  app.set_auth_hook(
    Some(fn(tok) {
      match tok {
        Some("tok-admin") => Some((10, []))
        Some("tok-alice") => Some((20, []))
        Some("tok-bob") => Some((30, []))
        _ => None
      }
    }),
  )

  let alice : AuthUser = { user_id: 20, is_admin: false }
  let bob : AuthUser = { user_id: 30, is_admin: false }

  // Seed data for Alice (user 20) and Bob (user 30) sharing keyword "Nebula"
  let c_alice = app.store.create_customer(
    "林总监",
    Some("Nebula Cloud Tech"),
    "following",
    Some("展会"),
    Some("VIP,云计算"),
    Some("Nebula 重点意向客户"),
    alice.user_id,
    Some("2026-12-31"),
    alice.user_id,
  )
  let _ = app.store.create_contact(
    c_alice.id,
    "陈小云",
    Some("Nebula 采购负责人"),
    Some("13900001111"),
    Some("chen@nebula.example"),
    true,
    Some("关键联系人"),
  )
  let _ = app.store.create_opportunity(
    c_alice.id,
    "Nebula 200 席企业订阅",
    "proposal",
    "open",
    alice.user_id,
    Some(240000.0),
    Some("2027-01-15"),
    None,
    Some("2026-12-31"),
    alice.user_id,
  )

  let c_bob = app.store.create_customer(
    "周总",
    Some("Nebula Logistics"),
    "lead",
    Some("官网"),
    None,
    Some("Bob 专属客户"),
    bob.user_id,
    None,
    bob.user_id,
  )
  let _ = app.store.create_opportunity(
    c_bob.id,
    "Nebula 物流数字化项目",
    "initial",
    "open",
    bob.user_id,
    Some(88000.0),
    None,
    None,
    None,
    bob.user_id,
  )

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"))
  defer srv.close()
  let port = srv.addr.port()

  @async.with_task_group(group => {
    group.spawn_bg(() => app.serve(srv), no_wait=true)

    // 1) Unauthenticated -> 401
    let (r_unauth, _) = http_req(
      port,
      @http.Get,
      "/apps/crm/api/unified-search?term=Nebula",
    )
    assert_eq(r_unauth.code, 401)

    // 2) Empty term -> empty entries, isPaginated=false, cursor=null
    let (r_empty, b_empty) = http_req(
      port,
      @http.Get,
      "/apps/crm/api/unified-search?term=%20%20",
      token=Some("tok-admin"),
    )
    assert_eq(r_empty.code, 200)
    let j_empty = parse_json_bytes(b_empty)
    assert_eq(as_bool(obj_get(j_empty, "isPaginated")), false)
    assert_eq(obj_get(j_empty, "cursor"), Json::null())
    match obj_get(j_empty, "entries") {
      Array(arr) => assert_eq(arr.length(), 0)
      _ => assert_true(false)
    }

    // 3) Admin sees all 5 hits (2 customers + 2 opportunities + 1 contact)
    let (r_adm, b_adm) = http_req(
      port,
      @http.Get,
      "/apps/crm/api/unified-search?term=Nebula&limit=20",
      token=Some("tok-admin"),
    )
    assert_eq(r_adm.code, 200)
    let j_adm = parse_json_bytes(b_adm)
    let adm_entries = match obj_get(j_adm, "entries") {
      Array(arr) => arr
      _ => []
    }
    assert_eq(adm_entries.length(), 5)
    assert_eq(as_bool(obj_get(j_adm, "isPaginated")), false)

    // Verify §1.5 contract on every entry
    let valid_tones = ["success", "danger", "warning", "info", "muted"]
    let mut saw_cust = false
    let mut saw_opp = false
    let mut saw_contact = false
    for e in adm_entries {
      let id = as_str(obj_get(e, "id"))
      assert_true(id != "")
      assert_true(as_str(obj_get(e, "title")) != "")
      if id.has_prefix("customer_") {
        saw_cust = true
      } else if id.has_prefix("opportunity_") {
        saw_opp = true
      } else if id.has_prefix("contact_") {
        saw_contact = true
      }
      match obj_get(e, "tags") {
        Array(tags) => {
          assert_true(tags.length() <= 3)
          for t in tags {
            assert_true(as_str(obj_get(t, "name")) != "")
            assert_true(valid_tones.contains(as_str(obj_get(t, "tone"))))
          }
        }
        _ => assert_true(false)
      }
      let open_obj = obj_get(e, "open")
      assert_eq(as_str(obj_get(open_obj, "key")), "home")
      match obj_get(open_obj, "query") {
        Object(qm) => {
          assert_true(qm.length() >= 1)
          for _, v in qm {
            match v {
              String(_) | Number(_, ..) | True | False => ()
              _ => assert_true(false)
            }
          }
        }
        _ => assert_true(false)
      }
    }
    assert_true(saw_cust)
    assert_true(saw_opp)
    assert_true(saw_contact)

    // 4) Owner isolation: Alice sees ONLY her 3 hits (never Bob's 2 hits)
    let (r_alice, b_alice) = http_req(
      port,
      @http.Get,
      "/apps/crm/api/unified-search?q=Nebula&limit=10",
      token=Some("tok-alice"),
      extra_headers=Map([("Accept-Language", "en-US")]),
    )
    assert_eq(r_alice.code, 200)
    let alice_entries = match obj_get(parse_json_bytes(b_alice), "entries") {
      Array(arr) => arr
      _ => []
    }
    assert_eq(alice_entries.length(), 3)
    for e in alice_entries {
      let title = as_str(obj_get(e, "title"))
      assert_false(title.contains("Logistics"))
      assert_false(title.contains("物流"))
      // Verify English tag translation
      match obj_get(e, "tags") {
        Array(tags) => {
          let first_tag = as_str(obj_get(tags[0], "name"))
          assert_true(
            first_tag == "Customer" ||
            first_tag == "Opportunity" ||
            first_tag == "Contact",
          )
        }
        _ => assert_true(false)
      }
    }

    // Bob sees ONLY his 2 hits
    let (r_bob, b_bob) = http_req(
      port,
      @http.Get,
      "/apps/crm/api/unified-search?term=Nebula&limit=10",
      token=Some("tok-bob"),
    )
    assert_eq(r_bob.code, 200)
    let bob_entries = match obj_get(parse_json_bytes(b_bob), "entries") {
      Array(arr) => arr
      _ => []
    }
    assert_eq(bob_entries.length(), 2)

    // 5) Pagination: admin limit=2 -> cursor="2" -> next 2 -> cursor="4" -> last 1 -> cursor=null
    let (_, b_p1) = http_req(
      port,
      @http.Get,
      "/apps/crm/api/unified-search?term=Nebula&limit=2&cursor=0",
      token=Some("tok-admin"),
    )
    let j_p1 = parse_json_bytes(b_p1)
    assert_eq(as_bool(obj_get(j_p1, "isPaginated")), true)
    assert_eq(as_str(obj_get(j_p1, "cursor")), "2")
    match obj_get(j_p1, "entries") {
      Array(arr) => assert_eq(arr.length(), 2)
      _ => assert_true(false)
    }

    let (_, b_p2) = http_req(
      port,
      @http.Get,
      "/apps/crm/api/unified-search?term=Nebula&limit=2&cursor=2",
      token=Some("tok-admin"),
    )
    let j_p2 = parse_json_bytes(b_p2)
    assert_eq(as_bool(obj_get(j_p2, "isPaginated")), true)
    assert_eq(as_str(obj_get(j_p2, "cursor")), "4")

    let (_, b_p3) = http_req(
      port,
      @http.Get,
      "/apps/crm/api/unified-search?term=Nebula&limit=2&cursor=4",
      token=Some("tok-admin"),
    )
    let j_p3 = parse_json_bytes(b_p3)
    assert_eq(as_bool(obj_get(j_p3, "isPaginated")), false)
    assert_eq(obj_get(j_p3, "cursor"), Json::null())
    match obj_get(j_p3, "entries") {
      Array(arr) => assert_eq(arr.length(), 1)
      _ => assert_true(false)
    }
  })
}
