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
  field_name : String,
  filename : String,
  content_type : String,
  content : Bytes,
) -> Bytes {
  let head = "--\{boundary}\r\n" +
    "Content-Disposition: form-data; name=\"\{field_name}\"; filename=\"\{filename}\"\r\n" +
    "Content-Type: \{content_type}\r\n\r\n"
  let tail = "\r\n--\{boundary}--\r\n"
  let h_bytes = @utf8.encode(head)
  let t_bytes = @utf8.encode(tail)
  let total = h_bytes.length() + content.length() + t_bytes.length()
  let arr : Array[Byte] = Array::make(total, b'\x00')
  let mut idx = 0
  for i in 0..<h_bytes.length() {
    arr[idx] = h_bytes[i]
    idx += 1
  }
  for i in 0..<content.length() {
    arr[idx] = content[i]
    idx += 1
  }
  for i in 0..<t_bytes.length() {
    arr[idx] = t_bytes[i]
    idx += 1
  }
  Bytes::from_array(arr)
}

///|
fn test_admin() -> @announcements_server.AuthUser {
  {
    userid: 1,
    nickname: "管理员",
    email: "admin@test.local",
    avatar: "",
    is_admin: true,
    token: "admin-token",
  }
}

///|
fn test_alice() -> @announcements_server.AuthUser {
  {
    userid: 2,
    nickname: "Alice",
    email: "alice@test.local",
    avatar: "",
    is_admin: false,
    token: "alice-token",
  }
}

///|
fn test_bob() -> @announcements_server.AuthUser {
  {
    userid: 3,
    nickname: "Bob",
    email: "bob@test.local",
    avatar: "",
    is_admin: false,
    token: "bob-token",
  }
}

///|
fn install_hooks(
  app : @announcements_server.AppState,
  sent : Array[(Int32, String)],
  badges : Array[(Int32, Int32)],
) -> Unit {
  app.set_auth_hook(
    Some(tok => {
      if tok == "admin-token" {
        Some(test_admin())
      } else if tok == "alice-token" {
        Some(test_alice())
      } else if tok == "bob-token" {
        Some(test_bob())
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
  app.set_badge_hook(Some((uid, count) => badges.push((uid, count))))
  app.set_departments_hook(
    Some(() => [
      {
        id: 10,
        name: "研发中心",
        parent_id: 0,
        owner_userid: 1,
        level: 0,
        member_count: 1,
        total_count: 3,
      },
      {
        id: 11,
        name: "前端组",
        parent_id: 10,
        owner_userid: 2,
        level: 1,
        member_count: 2,
        total_count: 2,
      },
      {
        id: 20,
        name: "行政部",
        parent_id: 0,
        owner_userid: 1,
        level: 0,
        member_count: 1,
        total_count: 1,
      },
    ]),
  )
  app.set_user_depts_hook(
    Some(tok => {
      if tok == "alice-token" {
        [11]
      } else if tok == "bob-token" {
        [20]
      } else {
        [10]
      }
    }),
  )
}

///|
async fn with_test_server(
  skip_seed~ : Bool = true,
  run~ : async (
    @announcements_server.AppState,
    String,
    Array[(Int32, String)],
    Array[(Int32, Int32)],
  ) -> Unit,
) -> Unit {
  let tmp = @fs.tmpdir(prefix="announcements_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })

  let sdir = "\{tmp}/public"
  let udir = "\{tmp}/uploads"
  @fs.mkdir("\{sdir}/assets", permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(udir, permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file(
    "\{sdir}/index.html",
    "<!doctype html><html><body>Announcements SPA</body></html>",
  )
  @fs.write_file("\{sdir}/assets/main.js", "console.log('announcements');")

  let config : @announcements_server.AppConfig = {
    db_path: "\{tmp}/announcements.db",
    uploads_dir: udir,
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "announcements",
    app_secret: "",
    version: @announcements_server.APP_VERSION,
    admin_user_ids: [1],
    default_nudge_cooldown_minutes: 30,
    skip_seed,
    dev_bypass_auth: false,
  }
  let app = @announcements_server.AppState::init(config)
  defer app.close()
  let sent : Array[(Int32, String)] = []
  let badges : Array[(Int32, Int32)] = []
  install_hooks(app, sent, badges)

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  defer srv.close()
  let base_url = "http://127.0.0.1:\{srv.addr.port()}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))
    run(app, base_url, sent, badges)
  })
}

///|
test "organization tree expand_department_ids and scope matching" {
  let depts : Array[@announcements_server.DepartmentLite] = [
    {
      id: 10,
      name: "研发中心",
      parent_id: 0,
      owner_userid: 1,
      level: 0,
      member_count: 1,
      total_count: 3,
    },
    {
      id: 11,
      name: "前端工程组",
      parent_id: 10,
      owner_userid: 2,
      level: 1,
      member_count: 1,
      total_count: 2,
    },
    {
      id: 12,
      name: "移动端小组",
      parent_id: 11,
      owner_userid: 2,
      level: 2,
      member_count: 1,
      total_count: 1,
    },
    {
      id: 20,
      name: "产品部",
      parent_id: 0,
      owner_userid: 3,
      level: 0,
      member_count: 1,
      total_count: 1,
    },
  ]

  let expanded_with_sub = @announcements_server.expand_department_ids(
    [10],
    depts,
    true,
  )
  expanded_with_sub.sort()
  assert_eq(expanded_with_sub, [10, 11, 12])

  let expanded_no_sub = @announcements_server.expand_department_ids(
    [10],
    depts,
    false,
  )
  assert_eq(expanded_no_sub, [10])

  let dummy_ann : @announcements_server.Announcement = {
    id: "ann_1",
    title: "测试",
    summary: "",
    content_md: "内容",
    category_id: "cat_policy",
    category_name: None,
    category_color: None,
    status: "published",
    is_pinned: false,
    require_ack: false,
    watermark_enabled: false,
    comments_enabled: true,
    scope_type: "departments",
    scope_department_ids: [10],
    scope_department_names: ["研发中心"],
    include_sub_departments: true,
    scope_user_ids: [],
    scope_users: [],
    target_user_ids: [],
    target_users: [],
    scheduled_at: None,
    published_at: None,
    expires_at: None,
    revoked_at: None,
    public_enabled: false,
    public_token: None,
    attachments: [],
    author_id: 1,
    author_name: "管理员",
    author_avatar: "",
    view_count: 0,
    last_nudge_at: None,
    created_at: "",
    updated_at: "",
  }

  assert_true(
    @announcements_server.is_user_in_announcement_scope(
      dummy_ann,
      5,
      user_department_ids=[12],
      all_departments=depts,
    ),
  )
  let no_sub_ann : @announcements_server.Announcement = {
    ..dummy_ann,
    include_sub_departments: false,
  }
  assert_false(
    @announcements_server.is_user_in_announcement_scope(
      no_sub_ann,
      5,
      user_department_ids=[12],
      all_departments=depts,
    ),
  )
  let users_ann : @announcements_server.Announcement = {
    ..dummy_ann,
    scope_type: "users",
    scope_user_ids: [2],
  }
  assert_false(
    @announcements_server.is_user_in_announcement_scope(users_ann, 3),
  )
  assert_true(
    @announcements_server.is_user_in_announcement_scope(users_ann, 2),
  )
}

///|
async test "in-place upgrade compatibility with legacy v0.1.0 SQLite schema and uploads" {
  let tmp = @fs.tmpdir(prefix="ann_legacy_v010_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })

  let db_path = "\{tmp}/announcements.db"
  let uploads_dir = "\{tmp}/uploads"
  let static_dir = "\{tmp}/public"
  @fs.mkdir(uploads_dir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(static_dir, permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file("\{static_dir}/index.html", "<html>SPA</html>")

  // 1. Seed a legacy v0.1.0 database directly via raw SQLite (exact v0.1.0 db.ts schema)
  let legacy_conn = @sqlite3.Connection::open(db_path)
  let legacy_sql =
    #|PRAGMA journal_mode = WAL;
    #|PRAGMA foreign_keys = ON;
    #|CREATE TABLE categories (
    #|  id TEXT PRIMARY KEY,
    #|  name TEXT NOT NULL,
    #|  color TEXT NOT NULL DEFAULT '#84c56a',
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  is_default INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE announcements (
    #|  id TEXT PRIMARY KEY,
    #|  title TEXT NOT NULL,
    #|  summary TEXT NOT NULL DEFAULT '',
    #|  content_md TEXT NOT NULL DEFAULT '',
    #|  category_id TEXT NOT NULL,
    #|  status TEXT NOT NULL DEFAULT 'draft',
    #|  is_pinned INTEGER NOT NULL DEFAULT 0,
    #|  require_ack INTEGER NOT NULL DEFAULT 0,
    #|  watermark_enabled INTEGER NOT NULL DEFAULT 0,
    #|  comments_enabled INTEGER NOT NULL DEFAULT 1,
    #|  scope_type TEXT NOT NULL DEFAULT 'all',
    #|  scope_department_ids TEXT NOT NULL DEFAULT '[]',
    #|  scope_department_names TEXT NOT NULL DEFAULT '[]',
    #|  include_sub_departments INTEGER NOT NULL DEFAULT 1,
    #|  scope_user_ids TEXT NOT NULL DEFAULT '[]',
    #|  scope_users_json TEXT NOT NULL DEFAULT '[]',
    #|  target_user_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  target_users_json TEXT NOT NULL DEFAULT '[]',
    #|  scheduled_at TEXT,
    #|  published_at TEXT,
    #|  expires_at TEXT,
    #|  revoked_at TEXT,
    #|  public_enabled INTEGER NOT NULL DEFAULT 0,
    #|  public_token TEXT UNIQUE,
    #|  attachments_json TEXT NOT NULL DEFAULT '[]',
    #|  author_id INTEGER NOT NULL,
    #|  author_name TEXT NOT NULL,
    #|  author_avatar TEXT DEFAULT '',
    #|  view_count INTEGER NOT NULL DEFAULT 0,
    #|  last_nudge_at TEXT,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE announcement_receipts (
    #|  announcement_id TEXT NOT NULL,
    #|  user_id INTEGER NOT NULL,
    #|  user_name TEXT NOT NULL DEFAULT '',
    #|  user_avatar TEXT DEFAULT '',
    #|  first_read_at TEXT NOT NULL,
    #|  acked_at TEXT,
    #|  PRIMARY KEY (announcement_id, user_id),
    #|  FOREIGN KEY (announcement_id) REFERENCES announcements(id) ON DELETE CASCADE
    #|);
    #|CREATE TABLE announcement_comments (
    #|  id TEXT PRIMARY KEY,
    #|  announcement_id TEXT NOT NULL,
    #|  user_id INTEGER NOT NULL,
    #|  user_name TEXT NOT NULL DEFAULT '',
    #|  user_avatar TEXT DEFAULT '',
    #|  content TEXT NOT NULL,
    #|  created_at TEXT NOT NULL,
    #|  FOREIGN KEY (announcement_id) REFERENCES announcements(id) ON DELETE CASCADE
    #|);
    #|CREATE TABLE announcement_nudges (
    #|  id TEXT PRIMARY KEY,
    #|  announcement_id TEXT NOT NULL,
    #|  operator_id INTEGER NOT NULL,
    #|  operator_name TEXT NOT NULL DEFAULT '',
    #|  target_count INTEGER NOT NULL DEFAULT 0,
    #|  sent_count INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  FOREIGN KEY (announcement_id) REFERENCES announcements(id) ON DELETE CASCADE
    #|);
    #|CREATE TABLE uploaded_files (
    #|  id TEXT PRIMARY KEY,
    #|  announcement_id TEXT,
    #|  original_name TEXT NOT NULL,
    #|  stored_name TEXT NOT NULL,
    #|  mime_type TEXT NOT NULL,
    #|  size INTEGER NOT NULL,
    #|  uploader_id INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE sys_settings (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|INSERT INTO categories VALUES ('cat_legacy', '旧版制度', '#2f7ae5', 10, 1, '2026-01-01T00:00:00.000Z');
    #|INSERT INTO sys_settings VALUES ('plugin_settings', '{"nudgeCooldownMinutes":45,"defaultWatermark":true,"defaultCommentsEnabled":true}', '2026-01-01T00:00:00.000Z');
    #|INSERT INTO uploaded_files VALUES ('att_0123456789abcdef0123', 'ann_legacy_001', 'legacy-handbook.pdf', 'att_0123456789abcdef0123.pdf', 'application/pdf', 15, 1, '2026-01-01T00:00:00.000Z');
    #|INSERT INTO announcements VALUES (
    #|  'ann_legacy_001', '旧版 v0.1.0 必读公告', '来自旧版的数据', '## 旧版正文', 'cat_legacy', 'published',
    #|  1, 1, 1, 1,
    #|  'users', '[]', '[]', 1,
    #|  '[2,3]', '[{"userid":2,"nickname":"Alice"},{"userid":3,"nickname":"Bob"}]',
    #|  '[2,3]', '[{"userid":2,"nickname":"Alice"},{"userid":3,"nickname":"Bob"}]',
    #|  NULL, '2026-01-02T08:00:00.000Z', NULL, NULL,
    #|  1, 'pub_0123456789abcdef',
    #|  '[{"id":"att_0123456789abcdef0123","name":"legacy-handbook.pdf","size":15,"mimeType":"application/pdf","url":"/apps/announcements/api/uploads/att_0123456789abcdef0123"}]',
    #|  1, '管理员', '', 7, NULL,
    #|  '2026-01-02T08:00:00.000Z', '2026-01-02T08:00:00.000Z'
    #|);
    #|INSERT INTO announcement_receipts VALUES ('ann_legacy_001', 2, 'Alice', '', '2026-01-02T09:00:00.000Z', '2026-01-02T09:05:00.000Z');
    #|INSERT INTO announcement_comments VALUES ('cmt_legacy_01', 'ann_legacy_001', 2, 'Alice', '', '旧版评论保留完好', '2026-01-02T09:06:00.000Z');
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

  // Write legacy uploaded PDF bytes on disk
  @fs.write_file(
    "\{uploads_dir}/att_0123456789abcdef0123.pdf",
    @utf8.encode("%PDF-1.4 legacy"),
  )

  // 2. Open with new MoonBit v0.2.0 AppState (in-place upgrade)
  let config : @announcements_server.AppConfig = {
    db_path,
    uploads_dir,
    static_dir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "announcements",
    app_secret: "",
    version: @announcements_server.APP_VERSION,
    admin_user_ids: [1],
    default_nudge_cooldown_minutes: 30,
    skip_seed: false,
    dev_bypass_auth: false,
  }
  let app = @announcements_server.AppState::init(config)
  defer app.close()
  let sent : Array[(Int32, String)] = []
  let badges : Array[(Int32, Int32)] = []
  install_hooks(app, sent, badges)

  // Verify WAL mode and zero data loss
  assert_eq(app.store.journal_mode().to_lower(), "wal")
  let settings = app.store.get_plugin_settings()
  assert_eq(settings.nudge_cooldown_minutes, 45)
  assert_true(settings.default_watermark)

  let cats = app.store.list_categories()
  assert_eq(cats.length(), 1)
  assert_eq(cats[0].id, "cat_legacy")

  let ann = app.store.get_announcement_by_id("ann_legacy_001").unwrap()
  assert_eq(ann.title, "旧版 v0.1.0 必读公告")
  assert_eq(ann.view_count, 7)
  assert_eq(ann.attachments.length(), 1)

  let cmts = app.store.list_comments("ann_legacy_001")
  assert_eq(cmts.length(), 1)
  assert_eq(cmts[0].content, "旧版评论保留完好")

  // Bob hasn't acked yet; Alice has
  assert_eq(app.store.count_unread_required_for_user(2), 0)
  assert_eq(app.store.count_unread_required_for_user(3), 1)

  // Boot HTTP server and verify read/write/public/attachment download on upgraded DB
  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  defer srv.close()
  let base_url = "http://127.0.0.1:\{srv.addr.port()}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))

    // Bob acks the legacy announcement
    let (ack_res, ack_body) = @http.post(
      "\{base_url}/api/announcements/ann_legacy_001/ack",
      "",
      headers=bearer_headers("bob-token"),
    )
    assert_eq(ack_res.code, 200)
    let ack_obj = parse_obj(ack_body.text())
    assert_eq(@announcements_server.json_int(ack_obj, "unreadRequiredCount", -1), 0)

    // Public read-only page & legacy bound attachment download work seamlessly
    let (pub_res, pub_body) = @http.get(
      "\{base_url}/api/public/pub_0123456789abcdef",
    )
    assert_eq(pub_res.code, 200)
    assert_true(pub_body.text().contains("legacy-handbook.pdf"))

    let (att_res, att_body) = @http.get(
      "\{base_url}/api/public/pub_0123456789abcdef/attachments/att_0123456789abcdef0123",
    )
    assert_eq(att_res.code, 200)
    assert_eq(att_body.text(), "%PDF-1.4 legacy")
  })
}

///|
async test "auth security redline 401, health 200, missing asset 404, SPA fallback" {
  with_test_server(run=(_app, base_url, _sent, _badges) => {
    // Public health endpoint -> 200
    let (h_res, h_body) = @http.get("\{base_url}/api/health")
    assert_eq(h_res.code, 200)
    assert_true(h_body.text().contains("moonbit-native"))

    // Missing Bearer Token on internal endpoints -> 401
    let (me_res, _) = @http.get("\{base_url}/api/me")
    assert_eq(me_res.code, 401)
    let (list_res, _) = @http.get("\{base_url}/api/announcements")
    assert_eq(list_res.code, 401)
    let (cat_res, _) = @http.get("\{base_url}/api/categories")
    assert_eq(cat_res.code, 401)
    let (exp_res, _) = @http.post(
      "\{base_url}/api/exports",
      "{\"filename\":\"a.xlsx\",\"contentBase64\":\"YQ==\"}",
      headers=json_headers(),
    )
    assert_eq(exp_res.code, 401)

    // Invalid token -> 401
    let (bad_res, _) = @http.get(
      "\{base_url}/api/me",
      headers=bearer_headers("invalid-tok"),
    )
    assert_eq(bad_res.code, 401)

    // Existing static asset -> 200; missing /assets/* -> 404 (never index.html)
    let (ok_asset, _) = @http.get("\{base_url}/assets/main.js")
    assert_eq(ok_asset.code, 200)
    let (miss_asset, _) = @http.get("\{base_url}/assets/does-not-exist.js")
    assert_eq(miss_asset.code, 404)

    // SPA routes (including /p/:token) -> 200 index.html
    let (spa_res, spa_body) = @http.get("\{base_url}/p/pub_abcdef0123456789")
    assert_eq(spa_res.code, 200)
    assert_true(spa_body.text().contains("Announcements SPA"))
  })
}

///|
async test "mandatory receipt ack, badge sync, and nudge cooldown protection" {
  with_test_server(run=(app, base_url, sent, badges) => {
    let ann = app.store.create_announcement({
      title: "季度合规必读",
      summary: "请全员确认",
      content_md: "正文内容",
      category_id: "cat_security",
      status: "published",
      is_pinned: true,
      require_ack: true,
      watermark_enabled: true,
      comments_enabled: true,
      scope_type: "users",
      scope_department_ids: [],
      scope_department_names: [],
      include_sub_departments: true,
      scope_user_ids: [2, 3],
      scope_users: [
        { userid: 2, nickname: "Alice", email: "", avatar: "" },
        { userid: 3, nickname: "Bob", email: "", avatar: "" },
      ],
      target_user_ids: [2, 3],
      target_users: [
        { userid: 2, nickname: "Alice", email: "", avatar: "" },
        { userid: 3, nickname: "Bob", email: "", avatar: "" },
      ],
      scheduled_at: None,
      expires_at: None,
      public_enabled: false,
      attachments: [],
      author_id: 1,
      author_name: "管理员",
      author_avatar: "",
    })

    assert_eq(app.store.count_unread_required_for_user(2), 1)
    assert_eq(app.store.count_unread_required_for_user(3), 1)

    // Alice acks -> badge pushed as 0 for Alice, Bob still 1
    let (ack_res, ack_body) = @http.post(
      "\{base_url}/api/announcements/\{ann.id}/ack",
      "",
      headers=bearer_headers("alice-token"),
    )
    assert_eq(ack_res.code, 200)
    let ack_obj = parse_obj(ack_body.text())
    assert_eq(@announcements_server.json_int(ack_obj, "unreadRequiredCount", -1), 0)
    assert_true(badges.contains((2, 0)))
    assert_eq(app.store.count_unread_required_for_user(3), 1)

    // Admin nudges unread -> only Bob (userid 3) receives bot card with .open-micro-app
    let (n1_res, n1_body) = @http.post(
      "\{base_url}/api/announcements/\{ann.id}/nudge",
      "",
      headers=bearer_headers("admin-token"),
    )
    assert_eq(n1_res.code, 200)
    let n1_obj = parse_obj(n1_body.text())
    assert_eq(@announcements_server.json_int(n1_obj, "targetCount", 0), 1)
    assert_eq(@announcements_server.json_int(n1_obj, "sentCount", 0), 1)
    assert_eq(sent.length(), 1)
    assert_eq(sent[0].0, 3)
    assert_true(sent[0].1.contains("open-micro-app"))
    assert_true(sent[0].1.contains("data-app-key=\"home\""))
    assert_true(sent[0].1.contains("\"announcementId\":\"\{ann.id}\""))

    // Second nudge inside cooldown window -> HTTP 429 NUDGE_COOLDOWN
    let (n2_res, n2_body) = @http.post(
      "\{base_url}/api/announcements/\{ann.id}/nudge",
      "",
      headers=bearer_headers("admin-token"),
    )
    assert_eq(n2_res.code, 429)
    let n2_obj = parse_obj(n2_body.text())
    assert_eq(@announcements_server.json_str(n2_obj, "code", ""), "NUDGE_COOLDOWN")
  })
}

///|
async test "periodic schedule check auto-publishes scheduled and expires due announcements" {
  with_test_server(run=(app, _base_url, sent, badges) => {
    let now_ms = @plugin_kit.now_ms()
    let past_iso = @plugin_kit.format_iso_ms(now_ms - 60_000L)
    let future_iso = @plugin_kit.format_iso_ms(now_ms + 3_600_000L)

    let scheduled = app.store.create_announcement({
      title: "定时发版通知",
      summary: "",
      content_md: "今晚升级",
      category_id: "cat_release",
      status: "scheduled",
      is_pinned: false,
      require_ack: true,
      watermark_enabled: false,
      comments_enabled: true,
      scope_type: "users",
      scope_department_ids: [],
      scope_department_names: [],
      include_sub_departments: true,
      scope_user_ids: [2],
      scope_users: [{ userid: 2, nickname: "Alice", email: "", avatar: "" }],
      target_user_ids: [2],
      target_users: [{ userid: 2, nickname: "Alice", email: "", avatar: "" }],
      scheduled_at: Some(past_iso),
      expires_at: Some(future_iso),
      public_enabled: false,
      attachments: [],
      author_id: 1,
      author_name: "管理员",
      author_avatar: "",
    })

    let expiring = app.store.create_announcement({
      title: "即将过期通知",
      summary: "",
      content_md: "已到期",
      category_id: "cat_holiday",
      status: "published",
      is_pinned: false,
      require_ack: true,
      watermark_enabled: false,
      comments_enabled: true,
      scope_type: "users",
      scope_department_ids: [],
      scope_department_names: [],
      include_sub_departments: true,
      scope_user_ids: [3],
      scope_users: [{ userid: 3, nickname: "Bob", email: "", avatar: "" }],
      target_user_ids: [3],
      target_users: [{ userid: 3, nickname: "Bob", email: "", avatar: "" }],
      scheduled_at: None,
      expires_at: Some(past_iso),
      public_enabled: false,
      attachments: [],
      author_id: 1,
      author_name: "管理员",
      author_avatar: "",
    })

    let res = app.run_schedule_check(now_ms~)
    assert_true(res.published_ids.contains(scheduled.id))
    assert_true(res.expired_ids.contains(expiring.id))
    assert_eq(app.store.get_announcement_by_id(scheduled.id).unwrap().status, "published")
    assert_eq(app.store.get_announcement_by_id(expiring.id).unwrap().status, "expired")
    assert_true(sent.length() == 1 && sent[0].0 == 2)
    assert_true(badges.contains((2, 1)))
    assert_true(badges.contains((3, 0)))
  })
}

///|
async test "attachment XSS upload blocking 400 and one-time 60s download short links" {
  with_test_server(run=(_app, base_url, _sent, _badges) => {
    let boundary = "----AnnTestBoundary98765"

    // 1. Dangerous extensions (.svg, .html, .js, .php, .exe) -> HTTP 400
    let bad_files : Array[(String, String, String)] = [
      ("xss.svg", "image/svg+xml", "<svg onload=alert(1)></svg>"),
      ("page.html", "text/html", "<html><script>alert(1)</script></html>"),
      ("evil.js", "application/javascript", "alert(1)"),
      ("shell.php", "application/x-httpd-php", "<?php echo 1; ?>"),
      ("run.exe", "application/octet-stream", "MZfake"),
      // Disguised XSS script inside .txt -> HTTP 400
      ("notes.txt", "text/plain", "hello <script>alert(1)</script> world"),
    ]

    for item in bad_files {
      let (fname, ctype, content) = item
      let body = build_multipart_body(
        boundary,
        "file",
        fname,
        ctype,
        @utf8.encode(content),
      )
      let hdrs = bearer_headers("admin-token")
      hdrs[@http.CaseInsensitiveString("Content-Type")] = "multipart/form-data; boundary=\{boundary}"
      let (res, _) = @http.post("\{base_url}/api/uploads", body, headers=hdrs)
      assert_eq(res.code, 400)
    }

    // 2. Valid PDF upload -> HTTP 201
    let pdf_bytes = @utf8.encode("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n")
    let ok_body = build_multipart_body(
      boundary,
      "file",
      "安全手册.pdf",
      "application/pdf",
      pdf_bytes,
    )
    let ok_hdrs = bearer_headers("admin-token")
    ok_hdrs[@http.CaseInsensitiveString("Content-Type")] = "multipart/form-data; boundary=\{boundary}"
    let (up_res, up_text) = @http.post(
      "\{base_url}/api/uploads",
      ok_body,
      headers=ok_hdrs,
    )
    assert_eq(up_res.code, 201)
    let up_obj = parse_obj(up_text.text())
    let att_id = match up_obj.get("attachment") {
      Some(Object(m)) => @announcements_server.json_str(m, "id", "")
      _ => ""
    }
    assert_true(att_id.has_prefix("att_"))

    // 3. Sign 60s one-time download short link -> 1st GET 200, 2nd GET 404
    let (sign_res, sign_text) = @http.post(
      "\{base_url}/api/downloads/sign",
      "{\"fileId\":\"\{att_id}\"}",
      headers=json_headers(token="admin-token"),
    )
    assert_eq(sign_res.code, 200)
    let sign_url = @announcements_server.json_str(
      parse_obj(sign_text.text()),
      "url",
      "",
    )
    assert_true(sign_url.has_prefix("/apps/announcements/api/downloads/"))

    let (dl1, dl1_body) = @http.get("\{base_url}\{sign_url}")
    assert_eq(dl1.code, 200)
    assert_eq(dl1_body.binary(), pdf_bytes)

    let (dl2, _) = @http.get("\{base_url}\{sign_url}")
    assert_eq(dl2.code, 404)

    // 4. SheetJS POST /api/exports one-time short link -> 1st GET 200, 2nd GET 404
    let payload_b64 = @plugin_kit.base64_encode(@utf8.encode("PK\u{0003}\u{0004}fake-xlsx"))
    let (exp_res, exp_text) = @http.post(
      "\{base_url}/api/exports",
      "{\"filename\":\"receipts.xlsx\",\"contentBase64\":\"\{payload_b64}\"}",
      headers=json_headers(token="admin-token"),
    )
    assert_eq(exp_res.code, 200)
    let exp_url = @announcements_server.json_str(
      parse_obj(exp_text.text()),
      "url",
      "",
    )
    let (edl1, edl1_body) = @http.get("\{base_url}\{exp_url}")
    assert_eq(edl1.code, 200)
    assert_eq(edl1_body.text(), "PK\u{0003}\u{0004}fake-xlsx")

    let (edl2, _) = @http.get("\{base_url}\{exp_url}")
    assert_eq(edl2.code, 404)
  })
}

///|
async test "permission isolation and public read-only sanitization" {
  with_test_server(run=(app, base_url, _sent, _badges) => {
    let ann = app.store.create_announcement({
      title: "对外开放通告",
      summary: "公开摘要",
      content_md: "欢迎访问对外服务说明",
      category_id: "cat_release",
      status: "published",
      is_pinned: false,
      require_ack: true,
      watermark_enabled: false,
      comments_enabled: true,
      scope_type: "users",
      scope_department_ids: [],
      scope_department_names: [],
      include_sub_departments: true,
      scope_user_ids: [2],
      scope_users: [{ userid: 2, nickname: "Alice", email: "", avatar: "" }],
      target_user_ids: [2],
      target_users: [{ userid: 2, nickname: "Alice", email: "", avatar: "" }],
      scheduled_at: None,
      expires_at: None,
      public_enabled: true,
      attachments: [],
      author_id: 1,
      author_name: "管理员",
      author_avatar: "",
    })

    // Bob is out of scope -> 403 on internal detail
    let (bob_get, _) = @http.get(
      "\{base_url}/api/announcements/\{ann.id}",
      headers=bearer_headers("bob-token"),
    )
    assert_eq(bob_get.code, 403)

    // Alice is in scope, not admin/author -> 403 on receipts, delete, create category
    let (alice_rec, _) = @http.get(
      "\{base_url}/api/announcements/\{ann.id}/receipts",
      headers=bearer_headers("alice-token"),
    )
    assert_eq(alice_rec.code, 403)

    let (alice_del, _) = @http.request(
      "\{base_url}/api/announcements/\{ann.id}",
      @http.Delete,
      bearer_headers("alice-token"),
      "",
    )
    assert_eq(alice_del.code, 403)

    let (alice_cat, _) = @http.post(
      "\{base_url}/api/categories",
      "{\"name\":\"非法分类\"}",
      headers=json_headers(token="alice-token"),
    )
    assert_eq(alice_cat.code, 403)

    // Alice posts an internal comment and acks
    let _ = app.store.record_ack(ann.id, 2, "Alice")
    let (cmt_res, _) = @http.post(
      "\{base_url}/api/announcements/\{ann.id}/comments",
      "{\"content\":\"仅内部可见评论\"}",
      headers=json_headers(token="alice-token"),
    )
    assert_eq(cmt_res.code, 201)

    // Public API (no token) returns strictly sanitized fields only
    let ptok = ann.public_token.unwrap()
    let (pub_res, pub_body) = @http.get("\{base_url}/api/public/\{ptok}")
    assert_eq(pub_res.code, 200)
    let pub_obj = parse_obj(pub_body.text())
    match pub_obj.get("announcement") {
      Some(Object(m)) => {
        assert_eq(@announcements_server.json_str(m, "title", ""), "对外开放通告")
        assert_true(m.get("targetUsers") is None)
        assert_true(m.get("targetUserIds") is None)
        assert_true(m.get("comments") is None)
        assert_true(m.get("receiptStats") is None)
        assert_true(m.get("scopeUsers") is None)
      }
      _ => abort("Expected announcement object in public response")
    }

    // Revoking immediately disables public link -> 404
    let (rev_res, _) = @http.post(
      "\{base_url}/api/announcements/\{ann.id}/status",
      "{\"action\":\"revoke\"}",
      headers=json_headers(token="admin-token"),
    )
    assert_eq(rev_res.code, 200)
    let (pub_after, _) = @http.get("\{base_url}/api/public/\{ptok}")
    assert_eq(pub_after.code, 404)
  })
}

///|
async test "pinned priority ordering via API and bot card markdown" {
  with_test_server(run=(app, base_url, _sent, _badges) => {
    let (r1, _) = @http.post(
      "\{base_url}/api/announcements",
      "{\"title\":\"普通公告\",\"contentMd\":\"普通内容\",\"categoryId\":\"cat_hr\",\"status\":\"published\",\"isPinned\":false,\"scopeType\":\"all\"}",
      headers=json_headers(token="admin-token"),
    )
    assert_eq(r1.code, 201)

    let (r2, b2) = @http.post(
      "\{base_url}/api/announcements",
      "{\"title\":\"置顶公告\",\"contentMd\":\"置顶内容\",\"categoryId\":\"cat_policy\",\"status\":\"published\",\"isPinned\":true,\"scopeType\":\"all\"}",
      headers=json_headers(token="admin-token"),
    )
    assert_eq(r2.code, 201)

    let (lr, lb) = @http.get(
      "\{base_url}/api/announcements",
      headers=bearer_headers("alice-token"),
    )
    assert_eq(lr.code, 200)
    let lo = parse_obj(lb.text())
    match lo.get("items") {
      Some(Array(items)) if items.length() >= 2 =>
        match items[0] {
          Object(first) =>
            assert_eq(
              @announcements_server.json_str(first, "title", ""),
              "置顶公告",
            )
          _ => abort("Expected object")
        }
      _ => abort("Expected at least 2 items")
    }

    let ann_id = match parse_obj(b2.text()).get("announcement") {
      Some(Object(m)) => @announcements_server.json_str(m, "id", "")
      _ => ""
    }
    let ann = app.store.get_announcement_by_id(ann_id).unwrap()
    let card = @announcements_server.build_announcement_bot_markdown(
      ann,
      "publish",
    )
    assert_true(card.contains("**【企业公告】置顶公告**"))
    assert_true(card.contains("data-app-key=\"home\""))
  })
}

///|
async test "static SPA serves pre-compressed .br and .gz with Vary header" {
  with_test_server(run=(app, base_url, _sent, _badges) => {
    let sdir = app.config.static_dir
    @fs.write_file("\{sdir}/assets/main.js.br", @utf8.encode("fake-br-payload"))
    let valid_gz = Bytes::from_array([
      b'\x1f', b'\x8b', b'\x08', b'\x00', b'\x00', b'\x00', b'\x00', b'\x00', b'\x00',
      b'\x03', b'\x4b', b'\xce', b'\xcf', b'\x2b', b'\xce', b'\xcf', b'\x49', b'\xd5',
      b'\xcb', b'\xc9', b'\x4f', b'\xd7', b'\x50', b'\x4f', b'\xcc', b'\xcb', b'\xcb',
      b'\x2f', b'\xcd', b'\x4b', b'\x4e', b'\xcd', b'\x4d', b'\xcd', b'\x2b', b'\x29',
      b'\x56', b'\xd7', b'\xb4', b'\x06', b'\x00', b'\x22', b'\x17', b'\x6e', b'\xc1',
      b'\x1d', b'\x00', b'\x00', b'\x00',
    ])
    @fs.write_file("\{sdir}/assets/main.js.gz", valid_gz)

    let br_hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    br_hdrs[@http.CaseInsensitiveString("Accept-Encoding")] = "gzip, deflate, br"
    let (r_br, b_br) = @http.get(
      "\{base_url}/assets/main.js",
      headers=br_hdrs,
    )
    assert_eq(r_br.code, 200)
    assert_eq(r_br.headers.get("content-encoding"), Some("br"))
    assert_eq(r_br.headers.get("vary"), Some("Accept-Encoding"))
    assert_eq(b_br.text(), "fake-br-payload")

    let gz_hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    gz_hdrs[@http.CaseInsensitiveString("Accept-Encoding")] = "gzip, deflate"
    let (r_gz, b_gz) = @http.get(
      "\{base_url}/assets/main.js",
      headers=gz_hdrs,
    )
    assert_eq(r_gz.code, 200)
    assert_eq(r_gz.headers.get("content-encoding"), Some("gzip"))
    assert_eq(r_gz.headers.get("vary"), Some("Accept-Encoding"))
    assert_eq(b_gz.binary(), valid_gz)

    let id_hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    id_hdrs[@http.CaseInsensitiveString("Accept-Encoding")] = "identity"
    let (r_plain, b_plain) = @http.get(
      "\{base_url}/assets/main.js",
      headers=id_hdrs,
    )
    assert_eq(r_plain.code, 200)
    assert_true(r_plain.headers.get("content-encoding") is None)
    assert_eq(b_plain.text(), "console.log('announcements');")
  })
}

///|
async test "federated unified-search: auth, empty term, scope isolation, pagination, bilingual tags & plain desc" {
  with_test_server(run=(_app, base_url, _sent, _badges) => {
    // 1. Unauthenticated -> 401
    let (r401, _) = @http.get("\{base_url}/api/unified-search?term=test")
    assert_eq(r401.code, 401)

    // 2. Empty term -> empty entries, isPaginated=false, cursor=null
    let (r_empty, b_empty) = @http.get(
      "\{base_url}/api/unified-search?term=",
      headers=bearer_headers("alice-token"),
    )
    assert_eq(r_empty.code, 200)
    let o_empty = parse_obj(b_empty.text())
    assert_eq(o_empty.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(o_empty.get("cursor"), Some(Json::null()))
    match o_empty.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("expected empty entries array")
    }

    // 3. Seed 3 announcements:
    //   a) All-company published, pinned + requireAck, with Markdown/HTML in body
    let (c1, _) = @http.post(
      "\{base_url}/api/announcements",
      "{\"title\":\"2026 联邦搜索全员通告\",\"summary\":\"\",\"contentMd\":\"## 标题\\n<b>重要</b> [链接](https://example.com) :::tip 提示::: 关键词 AlphaSearchKey\",\"categoryId\":\"cat_security\",\"status\":\"published\",\"isPinned\":true,\"requireAck\":true,\"scopeType\":\"all\"}",
      headers=json_headers(token="admin-token"),
    )
    assert_eq(c1.code, 201)

    //   b) Department 10 (研发中心 + sub-dept 11 前端组 -> Alice sees it, Bob in dept 20 MUST NOT)
    let (c2, _) = @http.post(
      "\{base_url}/api/announcements",
      "{\"title\":\"研发中心专属通告 AlphaSearchKey\",\"summary\":\"仅研发中心与前端组可见\",\"contentMd\":\"部门定向正文 AlphaSearchKey\",\"categoryId\":\"cat_release\",\"status\":\"published\",\"isPinned\":false,\"requireAck\":false,\"scopeType\":\"departments\",\"scopeDepartmentIds\":[10],\"includeSubDepartments\":true}",
      headers=json_headers(token="admin-token"),
    )
    assert_eq(c2.code, 201)

    //   c) Draft announcement -> visible to admin, MUST NOT be visible to Alice or Bob
    let (c3, _) = @http.post(
      "\{base_url}/api/announcements",
      "{\"title\":\"未发布草稿 AlphaSearchKey\",\"summary\":\"草稿摘要\",\"contentMd\":\"草稿正文 AlphaSearchKey\",\"categoryId\":\"cat_policy\",\"status\":\"draft\",\"scopeType\":\"all\"}",
      headers=json_headers(token="admin-token"),
    )
    assert_eq(c3.code, 201)

    // 4. Bob (dept 20) sees ONLY the all-company published announcement (1 hit)
    let (r_bob, b_bob) = @http.get(
      "\{base_url}/api/unified-search?q=AlphaSearchKey",
      headers=bearer_headers("bob-token"),
    )
    assert_eq(r_bob.code, 200)
    let o_bob = parse_obj(b_bob.text())
    assert_eq(o_bob.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(o_bob.get("cursor"), Some(Json::null()))
    match o_bob.get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 1)
        match arr[0] {
          Object(e0) => {
            assert_eq(
              @announcements_server.json_str(e0, "title", ""),
              "2026 联邦搜索全员通告",
            )
            let desc = @announcements_server.json_str(e0, "desc", "")
            assert_false(desc.contains("<b>"))
            assert_false(desc.contains(":::"))
            assert_false(desc.contains("https://example.com"))
            assert_true(desc.contains("AlphaSearchKey"))
            // open.key & open.query
            match e0.get("open") {
              Some(Object(op)) => {
                assert_eq(op.get("key"), Some(Json::string("home")))
                match op.get("query") {
                  Some(Object(qm)) =>
                    assert_true(qm.get("announcementId") is Some(String(_)))
                  _ => abort("missing open.query")
                }
              }
              _ => abort("missing open")
            }
            // tags <= 3 and zh labels by default
            match e0.get("tags") {
              Some(Array(tags)) => {
                assert_true(tags.length() >= 2 && tags.length() <= 3)
                assert_true(Json::array(tags).stringify().contains("需签收"))
                assert_true(Json::array(tags).stringify().contains("置顶"))
              }
              _ => abort("missing tags")
            }
          }
          _ => abort("entry not object")
        }
      }
      _ => abort("expected bob entries")
    }

    // 5. Alice (dept 11 under dept 10) sees 2 hits (all-company + dept 10), excludes draft;
    //    test cursor pagination (limit=1) + Accept-Language: en-US bilingual tags
    let en_hdrs = bearer_headers("alice-token")
    en_hdrs[@http.CaseInsensitiveString("Accept-Language")] = "en-US,en;q=0.9"
    let (r_p1, b_p1) = @http.get(
      "\{base_url}/api/unified-search?term=AlphaSearchKey&limit=1&cursor=0",
      headers=en_hdrs,
    )
    assert_eq(r_p1.code, 200)
    let o_p1 = parse_obj(b_p1.text())
    assert_eq(o_p1.get("isPaginated"), Some(Json::boolean(true)))
    assert_eq(o_p1.get("cursor"), Some(Json::string("1")))
    match o_p1.get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 1)
        let s = arr[0].stringify()
        assert_true(s.contains("Ack Required"))
        assert_true(s.contains("Pinned"))
      }
      _ => abort("expected p1 entries")
    }

    let (r_p2, b_p2) = @http.get(
      "\{base_url}/api/unified-search?term=AlphaSearchKey&limit=1&cursor=1",
      headers=en_hdrs,
    )
    assert_eq(r_p2.code, 200)
    let o_p2 = parse_obj(b_p2.text())
    assert_eq(o_p2.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(o_p2.get("cursor"), Some(Json::null()))
    match o_p2.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 1)
      _ => abort("expected p2 entries")
    }

    // 6. Admin sees all 3 hits (including draft with English/Chinese Draft tag)
    let (r_adm, b_adm) = @http.get(
      "\{base_url}/api/unified-search?term=AlphaSearchKey&limit=50",
      headers=bearer_headers("admin-token"),
    )
    assert_eq(r_adm.code, 200)
    match parse_obj(b_adm.text()).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 3)
      _ => abort("expected 3 hits for admin")
    }
  })
}
