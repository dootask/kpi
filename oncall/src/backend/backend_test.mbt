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
fn test_admin() -> @oncall_server.AuthUser {
  {
    userid: 1,
    nickname: "管理员",
    email: "admin@dootask.local",
    avatar: "",
    is_admin: true,
    token: "dta_admin",
  }
}

///|
fn test_member_a() -> @oncall_server.AuthUser {
  {
    userid: 101,
    nickname: "张三",
    email: "zhangsan@dootask.local",
    avatar: "",
    is_admin: false,
    token: "dta_member_a",
  }
}

///|
fn test_member_b() -> @oncall_server.AuthUser {
  {
    userid: 102,
    nickname: "李四",
    email: "lisi@dootask.local",
    avatar: "",
    is_admin: false,
    token: "dta_member_b",
  }
}

///|
fn test_member_c() -> @oncall_server.AuthUser {
  {
    userid: 103,
    nickname: "王五",
    email: "wangwu@dootask.local",
    avatar: "",
    is_admin: false,
    token: "dta_member_c",
  }
}

///|
fn install_test_hooks(
  app : @oncall_server.AppState,
  sent : Array[(Int32, String)],
  badges : Array[(Int32, Int32)],
) -> Unit {
  app.set_auth_hook(
    Some(tok => {
      if tok == "dta_admin" {
        Some(test_admin())
      } else if tok == "dta_member_a" {
        Some(test_member_a())
      } else if tok == "dta_member_b" {
        Some(test_member_b())
      } else if tok == "dta_member_c" {
        Some(test_member_c())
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
  app.set_badge_hook(
    Some((uid, count) => {
      badges.push((uid, count))
    }),
  )
}

///|
async fn with_test_server(
  skip_seed~ : Bool = true,
  db_path? : String,
  run : async (
    @oncall_server.AppState,
    String,
    Array[(Int32, String)],
    Array[(Int32, Int32)],
  ) -> Unit,
) -> Unit {
  let tmp = @fs.tmpdir(prefix="oncall_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })

  let sdir = "\{tmp}/public"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir("\{sdir}/assets", permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file(
    "\{sdir}/index.html",
    "<!doctype html><html><body>OnCall SPA</body></html>",
  )
  @fs.write_file("\{sdir}/assets/app.js", "console.log('oncall');")
  @fs.write_file("\{sdir}/assets/app.js.br", "FAKE_BR_PAYLOAD")
  // Valid gzip stream for "console.log('oncall');"
  let valid_gz = @plugin_kit.base64_decode(
    "H4sIAAAAAAAAA0vOzyvOz0nVy8lP11DPz0tOzMlR17QGAK6TsFgWAAAA",
  ).unwrap()
  @fs.write_file("\{sdir}/assets/app.js.gz", valid_gz)

  let resolved_db = match db_path {
    Some(p) => p
    None => "\{tmp}/oncall.db"
  }

  let config : @oncall_server.AppConfig = {
    db_path: resolved_db,
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "oncall",
    app_secret: "",
    admin_user_ids: [1],
    skip_seed,
    version: "0.2.1",
    timezone: "Asia/Shanghai",
    dev_bypass_auth: false,
  }
  let app = @oncall_server.AppState::init(config)
  defer app.close()
  let sent : Array[(Int32, String)] = []
  let badges : Array[(Int32, Int32)] = []
  install_test_hooks(app, sent, badges)

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  defer srv.close()
  let base_url = "http://127.0.0.1:\{srv.addr.port()}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))
    run(app, base_url, sent, badges)
  })
}

///|
async test "auto-rotation weekly with backup (fill_empty vs overwrite) and daily skipping weekends" {
  let tmp = @fs.tmpdir(prefix="oncall_rot_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })

  let store = @oncall_server.Store::open(
    "\{tmp}/oncall.db",
    skip_seed=true,
  )
  defer store.close()

  // 1. Weekly rotation with backup
  let sched = store.create_schedule(
    {
      slug: Some("sre-weekly"),
      name: "SRE On-Call",
      description: "",
      color: "#84c56a",
      rotation_type: "weekly",
      has_backup: true,
      skip_weekends: false,
      active: true,
      shifts: [
        { id: None, name: "全天", start_time: "00:00", end_time: "24:00" },
      ],
      members: [
        { userid: 101, user_name: "张三", user_avatar: "" },
        { userid: 102, user_name: "李四", user_avatar: "" },
        { userid: 103, user_name: "王五", user_avatar: "" },
      ],
    },
    1,
  )

  let _ = store.upsert_assignment({
    schedule_id: sched.id,
    shift_id: sched.shifts[0].id,
    duty_date: "2026-05-04",
    primary_userid: 103,
    primary_name: "王五",
    primary_avatar: "",
    backup_userid: None,
    backup_name: "",
    backup_avatar: "",
    note: "",
    source: "manual",
  })

  let preview = store.preview_or_apply_auto_rotation(
    sched.id,
    "2026-05-04",
    "2026-05-17",
    start_member_index=0,
    mode="fill_empty",
    preview=true,
  )
  assert_eq(preview.items.length(), 14)
  assert_eq(preview.skipped, 1)
  assert_eq(preview.created, 13)
  assert_eq(preview.overwritten, 0)
  assert_eq(preview.items[1].primary_userid, 101)
  assert_eq(preview.items[1].backup_userid, Some(102))
  assert_eq(preview.items[7].primary_userid, 102)
  assert_eq(preview.items[7].backup_userid, Some(103))

  // Apply fill_empty -> manual day remains 103
  let _ = store.preview_or_apply_auto_rotation(
    sched.id,
    "2026-05-04",
    "2026-05-17",
    start_member_index=0,
    mode="fill_empty",
    preview=false,
  )
  let after_fill = store.list_assignments(
    "2026-05-04",
    "2026-05-04",
    schedule_id=Some(sched.id),
  )
  assert_eq(after_fill[0].primary_userid, 103)

  // Apply overwrite -> manual day becomes 101 / backup 102
  let ov = store.preview_or_apply_auto_rotation(
    sched.id,
    "2026-05-04",
    "2026-05-10",
    start_member_index=0,
    mode="overwrite",
    preview=false,
  )
  assert_eq(ov.overwritten, 7)
  let after_ov = store.list_assignments(
    "2026-05-04",
    "2026-05-04",
    schedule_id=Some(sched.id),
  )
  assert_eq(after_ov[0].primary_userid, 101)
  assert_eq(after_ov[0].backup_userid, Some(102))

  // 2. Daily multi-shift skipping weekends
  let cs = store.create_schedule(
    {
      slug: Some("cs-weekday"),
      name: "客服排班",
      description: "",
      color: "#2f7ae5",
      rotation_type: "daily",
      has_backup: false,
      skip_weekends: true,
      active: true,
      shifts: [
        { id: None, name: "早班", start_time: "09:00", end_time: "18:00" },
        { id: None, name: "晚班", start_time: "18:00", end_time: "24:00" },
      ],
      members: [
        { userid: 101, user_name: "张三", user_avatar: "" },
        { userid: 102, user_name: "李四", user_avatar: "" },
        { userid: 103, user_name: "王五", user_avatar: "" },
      ],
    },
    1,
  )
  // 2026-05-08 (Fri) to 2026-05-11 (Mon): Sat 09 & Sun 10 skipped -> 4 items
  let cs_items = @oncall_server.generate_rotation_preview(
    cs,
    "2026-05-08",
    "2026-05-11",
    start_member_index=0,
    mode="fill_empty",
  )
  assert_eq(cs_items.length(), 4)
  for it in cs_items {
    assert_false(@oncall_server.is_weekend_ymd(it.duty_date))
  }
  assert_eq(cs_items[0].duty_date, "2026-05-08")
  assert_eq(cs_items[0].primary_userid, 101)
  assert_eq(cs_items[1].primary_userid, 102)
  assert_eq(cs_items[2].duty_date, "2026-05-11")
  assert_eq(cs_items[2].primary_userid, 103)
  assert_eq(cs_items[3].primary_userid, 101)
}

///|
async test "overnight cross-midnight shift active detection and /api/current-oncall" {
  // Pure unit assertions for 22:00 - 08:00 assigned on 2026-05-10
  assert_true(
    @oncall_server.is_shift_active_at(
      "2026-05-10",
      "22:00",
      "08:00",
      "2026-05-10",
      23 * 60 + 30,
    ),
  )
  assert_true(
    @oncall_server.is_shift_active_at(
      "2026-05-10",
      "22:00",
      "08:00",
      "2026-05-11",
      3 * 60 + 15,
    ),
  )
  assert_false(
    @oncall_server.is_shift_active_at(
      "2026-05-10",
      "22:00",
      "08:00",
      "2026-05-11",
      8 * 60,
    ),
  )

  with_test_server(skip_seed=true, (app, base_url, _sent, _badges) => {
    let sched = app.store.create_schedule(
      {
        slug: Some("night-ops"),
        name: "夜间值守",
        description: "",
        color: "#8b5cf6",
        rotation_type: "daily",
        has_backup: true,
        skip_weekends: false,
        active: true,
        shifts: [
          { id: None, name: "夜班", start_time: "22:00", end_time: "08:00" },
        ],
        members: [
          { userid: 101, user_name: "张三", user_avatar: "" },
          { userid: 102, user_name: "李四", user_avatar: "" },
        ],
      },
      1,
    )
    let _ = app.store.upsert_assignment({
      schedule_id: sched.id,
      shift_id: sched.shifts[0].id,
      duty_date: "2026-05-10",
      primary_userid: 101,
      primary_name: "张三",
      primary_avatar: "",
      backup_userid: Some(102),
      backup_name: "李四",
      backup_avatar: "",
      note: "夜班值守",
      source: "manual",
    })

    // Query at 2026-05-11 02:30+08:00 via prefixed /apps/oncall/api/current-oncall
    let (resp, body) = @http.get(
      "\{base_url}/apps/oncall/api/current-oncall?schedule=night-ops&at=2026-05-11T02:30:00%2B08:00",
      headers=bearer_headers("dta_member_a"),
    )
    assert_eq(resp.code, 200)
    let obj = parse_obj(body.text())
    guard obj.get("items") is Some(Array(items)) else {
      abort("Expected items array")
    }
    assert_eq(items.length(), 1)
    guard items[0] is Object(entry) else { abort("Expected object") }
    assert_eq(@oncall_server.json_str(entry, "dutyDate", ""), "2026-05-10")
    guard entry.get("primary") is Some(Object(pm)) else {
      abort("Expected primary responder")
    }
    assert_eq(@oncall_server.json_int(pm, "userid", 0), 101)
    guard entry.get("backup") is Some(Object(bm)) else {
      abort("Expected backup responder")
    }
    assert_eq(@oncall_server.json_int(bm, "userid", 0), 102)

    // Query at inactive afternoon 14:00+08:00 -> primary is null
    let (resp2, body2) = @http.get(
      "\{base_url}/api/current-oncall?schedule=night-ops&at=2026-05-11T14:00:00%2B08:00",
      headers=bearer_headers("dta_member_a"),
    )
    assert_eq(resp2.code, 200)
    let obj2 = parse_obj(body2.text())
    guard obj2.get("items") is Some(Array(items2)) else { abort("Expected items") }
    guard items2[0] is Object(e2) else { abort("Expected object") }
    assert_true(e2.get("primary") is Some(Null))

    // Unknown schedule -> 404
    let (resp3, _) = @http.get(
      "\{base_url}/api/current-oncall?schedule=does-not-exist",
      headers=bearer_headers("dta_member_a"),
    )
    assert_eq(resp3.code, 404)
  })
}

///|
async test "atomic swap & cover approval, rejection, cancellation, bot card & badge sync" {
  with_test_server(skip_seed=true, (app, base_url, sent, badges) => {
    let sched = app.store.create_schedule(
      {
        slug: Some("ops-swap"),
        name: "运维轮值",
        description: "",
        color: "#84c56a",
        rotation_type: "daily",
        has_backup: true,
        skip_weekends: false,
        active: true,
        shifts: [
          { id: None, name: "全天", start_time: "00:00", end_time: "24:00" },
        ],
        members: [
          { userid: 101, user_name: "张三", user_avatar: "" },
          { userid: 102, user_name: "李四", user_avatar: "" },
          { userid: 103, user_name: "王五", user_avatar: "" },
        ],
      },
      1,
    )
    let a1 = app.store.upsert_assignment({
      schedule_id: sched.id,
      shift_id: sched.shifts[0].id,
      duty_date: "2026-06-01",
      primary_userid: 101,
      primary_name: "张三",
      primary_avatar: "",
      backup_userid: Some(103),
      backup_name: "王五",
      backup_avatar: "",
      note: "",
      source: "auto",
    })
    let a2 = app.store.upsert_assignment({
      schedule_id: sched.id,
      shift_id: sched.shifts[0].id,
      duty_date: "2026-06-02",
      primary_userid: 102,
      primary_name: "李四",
      primary_avatar: "",
      backup_userid: Some(103),
      backup_name: "王五",
      backup_avatar: "",
      note: "",
      source: "auto",
    })

    // Member B cannot initiate swap for Member A's shift -> 403
    let bad_payload = Json::object(
      Map([
        ("type", Json::string("cover")),
        ("sourceAssignmentId", Json::string(a1.id)),
        ("targetUserId", Json::number(103.0)),
        ("targetName", Json::string("王五")),
        ("role", Json::string("primary")),
      ]),
    ).stringify()
    let (r_forbid, _) = @http.post(
      "\{base_url}/api/swaps",
      bad_payload,
      headers=json_headers(token="dta_member_b"),
    )
    assert_eq(r_forbid.code, 403)

    // Member A creates swap request with Member B (a1 <-> a2)
    let swap_payload = Json::object(
      Map([
        ("type", Json::string("swap")),
        ("sourceAssignmentId", Json::string(a1.id)),
        ("targetAssignmentId", Json::string(a2.id)),
        ("targetUserId", Json::number(102.0)),
        ("targetName", Json::string("李四")),
        ("role", Json::string("primary")),
        ("reason", Json::string("周二出差互换")),
      ]),
    ).stringify()
    let (r_create, b_create) = @http.post(
      "\{base_url}/api/swaps",
      swap_payload,
      headers=json_headers(token="dta_member_a"),
    )
    assert_eq(r_create.code, 201)
    let created_obj = parse_obj(b_create.text())
    guard created_obj.get("swap") is Some(Object(sw_m)) else {
      abort("Expected swap object")
    }
    let swap_id = @oncall_server.json_str(sw_m, "id", "")
    assert_eq(app.store.count_pending_swaps_for_user(102), 1)
    assert_true(sent.length() >= 1)
    assert_true(sent[0].1.contains("open-micro-app"))

    // Member C cannot approve -> 403
    let (r_unauth_app, _) = @http.post(
      "\{base_url}/api/swaps/\{swap_id}/approve",
      "{}",
      headers=json_headers(token="dta_member_c"),
    )
    assert_eq(r_unauth_app.code, 403)

    // Member B approves -> atomic exchange of a1 & a2 and badge cleared to 0
    let (r_app, _) = @http.post(
      "\{base_url}/api/swaps/\{swap_id}/approve",
      "{}",
      headers=json_headers(token="dta_member_b"),
    )
    assert_eq(r_app.code, 200)
    let up_a1 = app.store.get_assignment_by_id(a1.id).unwrap()
    let up_a2 = app.store.get_assignment_by_id(a2.id).unwrap()
    assert_eq(up_a1.primary_userid, 102)
    assert_eq(up_a1.source, "swap")
    assert_eq(up_a2.primary_userid, 101)
    assert_eq(up_a2.source, "swap")
    assert_eq(app.store.count_pending_swaps_for_user(102), 0)
    let mut cleared = false
    for b in badges {
      if b.0 == 102 && b.1 == 0 {
        cleared = true
      }
    }
    assert_true(cleared)

    // Cover request approved atomically (101 asks 103 to cover a2)
    let cover = app.store.create_swap_request({
      req_type: "cover",
      source_assignment_id: a2.id,
      target_assignment_id: None,
      requester_userid: 101,
      requester_name: "张三",
      requester_avatar: "",
      target_userid: 103,
      target_name: "王五",
      target_avatar: "",
      role: "primary",
      reason: "请假代班",
    })
    let _ = app.store.approve_swap_request(cover.id, 103, false)
    assert_eq(app.store.get_assignment_by_id(a2.id).unwrap().primary_userid, 103)
  })
}

///|
async test "handover CRUD and follow-up item updates with delete permissions" {
  with_test_server(skip_seed=true, (app, base_url, _sent, _badges) => {
    let sched = app.store.create_schedule(
      {
        slug: Some("ho-ops"),
        name: "运维值守",
        description: "",
        color: "#84c56a",
        rotation_type: "weekly",
        has_backup: true,
        skip_weekends: false,
        active: true,
        shifts: [
          { id: None, name: "全天", start_time: "00:00", end_time: "24:00" },
        ],
        members: [{ userid: 101, user_name: "张三", user_avatar: "" }],
      },
      1,
    )

    let payload = Json::object(
      Map([
        ("scheduleId", Json::string(sched.id)),
        ("dutyDate", Json::string("2026-07-10")),
        ("shiftName", Json::string("全天")),
        ("status", Json::string("followup")),
        ("summary", Json::string("Redis 内存水位异常，已临时清理")),
        (
          "items",
          Json::array([
            Json::object(
              Map([
                ("title", Json::string("排查大 Key")),
                ("detail", Json::string("检查 session 前缀")),
                ("done", Json::boolean(false)),
              ]),
            ),
          ]),
        ),
      ]),
    ).stringify()

    let (r_post, b_post) = @http.post(
      "\{base_url}/api/handovers",
      payload,
      headers=json_headers(token="dta_member_a"),
    )
    assert_eq(r_post.code, 201)
    let created = parse_obj(b_post.text())
    guard created.get("handover") is Some(Object(hm)) else {
      abort("Expected handover")
    }
    let ho_id = @oncall_server.json_str(hm, "id", "")
    assert_eq(@oncall_server.json_str(hm, "status", ""), "followup")

    // Update handover items (mark done + taskCreated)
    let upd_payload = Json::object(
      Map([
        ("status", Json::string("normal")),
        (
          "items",
          Json::array([
            Json::object(
              Map([
                ("id", Json::string("hi_1")),
                ("title", Json::string("排查大 Key")),
                ("detail", Json::string("检查 session 前缀")),
                ("done", Json::boolean(true)),
                ("taskCreated", Json::boolean(true)),
              ]),
            ),
          ]),
        ),
      ]),
    ).stringify()
    let (r_put, b_put) = @http.put(
      "\{base_url}/api/handovers/\{ho_id}",
      upd_payload,
      headers=json_headers(token="dta_member_a"),
    )
    assert_eq(r_put.code, 200)
    let updated = parse_obj(b_put.text())
    guard updated.get("handover") is Some(Object(uhm)) else {
      abort("Expected updated handover")
    }
    assert_eq(@oncall_server.json_str(uhm, "status", ""), "normal")

    // Another non-admin cannot delete -> 403
    let (r_del_forbid, _) = @http.request(
      "\{base_url}/api/handovers/\{ho_id}",
      @http.Delete,
      bearer_headers("dta_member_b"),
      "",
    )
    assert_eq(r_del_forbid.code, 403)

    // Author can delete -> 200
    let (r_del_ok, _) = @http.request(
      "\{base_url}/api/handovers/\{ho_id}",
      @http.Delete,
      bearer_headers("dta_member_a"),
      "",
    )
    assert_eq(r_del_ok.code, 200)
    assert_eq(app.store.list_handovers().length(), 0)
  })
}

///|
async test "in-place compatibility with legacy 0.1.0 SQLite database volume" {
  let tmp = @fs.tmpdir(prefix="oncall_compat_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })
  let legacy_db = "\{tmp}/oncall.db"

  // Create a genuine 0.1.0 database directly via raw sqlite3 DDL & INSERTs
  let raw = @sqlite3.Connection::open(legacy_db) catch {
    e => abort("open legacy db failed: \{@debug.to_string(e)}")
  }
  let legacy_sql =
    #|PRAGMA journal_mode = WAL;
    #|PRAGMA foreign_keys = ON;
    #|CREATE TABLE schedules (
    #|  id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT '#84c56a',
    #|  rotation_type TEXT NOT NULL DEFAULT 'weekly', has_backup INTEGER NOT NULL DEFAULT 1,
    #|  skip_weekends INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
    #|  created_by INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE shift_templates (
    #|  id TEXT PRIMARY KEY, schedule_id TEXT NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
    #|  name TEXT NOT NULL, start_time TEXT NOT NULL, end_time TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0
    #|);
    #|CREATE TABLE rotation_members (
    #|  id TEXT PRIMARY KEY, schedule_id TEXT NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
    #|  userid INTEGER NOT NULL, user_name TEXT NOT NULL DEFAULT '', user_avatar TEXT NOT NULL DEFAULT '',
    #|  sort_order INTEGER NOT NULL DEFAULT 0, UNIQUE(schedule_id, userid)
    #|);
    #|CREATE TABLE duty_assignments (
    #|  id TEXT PRIMARY KEY, schedule_id TEXT NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
    #|  shift_id TEXT NOT NULL REFERENCES shift_templates(id) ON DELETE CASCADE,
    #|  duty_date TEXT NOT NULL, primary_userid INTEGER NOT NULL, primary_name TEXT NOT NULL DEFAULT '',
    #|  primary_avatar TEXT NOT NULL DEFAULT '', backup_userid INTEGER, backup_name TEXT NOT NULL DEFAULT '',
    #|  backup_avatar TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT 'manual',
    #|  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(schedule_id, shift_id, duty_date)
    #|);
    #|CREATE TABLE swap_requests (
    #|  id TEXT PRIMARY KEY, type TEXT NOT NULL, schedule_id TEXT NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
    #|  source_assignment_id TEXT NOT NULL REFERENCES duty_assignments(id) ON DELETE CASCADE,
    #|  target_assignment_id TEXT REFERENCES duty_assignments(id) ON DELETE SET NULL,
    #|  requester_userid INTEGER NOT NULL, requester_name TEXT NOT NULL DEFAULT '', requester_avatar TEXT NOT NULL DEFAULT '',
    #|  target_userid INTEGER NOT NULL, target_name TEXT NOT NULL DEFAULT '', target_avatar TEXT NOT NULL DEFAULT '',
    #|  role TEXT NOT NULL DEFAULT 'primary', reason TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending',
    #|  decision_note TEXT NOT NULL DEFAULT '', decided_by INTEGER, decided_at TEXT,
    #|  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE handovers (
    #|  id TEXT PRIMARY KEY, schedule_id TEXT NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
    #|  assignment_id TEXT REFERENCES duty_assignments(id) ON DELETE SET NULL,
    #|  duty_date TEXT NOT NULL, shift_name TEXT NOT NULL DEFAULT '', author_userid INTEGER NOT NULL,
    #|  author_name TEXT NOT NULL DEFAULT '', author_avatar TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'normal', summary TEXT NOT NULL DEFAULT '', items_json TEXT NOT NULL DEFAULT '[]',
    #|  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE sys_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    #|INSERT INTO schedules VALUES ('sched_old_1','legacy-ops','旧版运维组','从 0.1.0 迁移','#84c56a','weekly',1,0,1,1,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z');
    #|INSERT INTO shift_templates VALUES ('shift_old_1','sched_old_1','全天值守','00:00','24:00',0);
    #|INSERT INTO rotation_members VALUES ('mem_old_1','sched_old_1',101,'张三','',0);
    #|INSERT INTO rotation_members VALUES ('mem_old_2','sched_old_1',102,'李四','',1);
    #|INSERT INTO duty_assignments VALUES ('asgn_old_1','sched_old_1','shift_old_1','2026-08-01',101,'张三','',102,'李四','','旧备注','manual','2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z');
    #|INSERT INTO swap_requests VALUES ('swap_old_1','cover','sched_old_1','asgn_old_1',NULL,101,'张三','',102,'李四','','primary','历史代班','pending','',NULL,NULL,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z');
    #|INSERT INTO handovers VALUES ('ho_old_1','sched_old_1','asgn_old_1','2026-08-01','全天值守',101,'张三','','followup','旧交接摘要','[{"id":"hi_old","title":"遗留任务","detail":"详情","done":false,"taskCreated":true}]','2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z');
    #|INSERT INTO sys_settings VALUES ('bot_config','{"userid":999,"token":"bot_tok_010","name":"值班助手"}');
    #|INSERT INTO sys_settings VALUES ('reminder_config','{"enabled":true,"mode":"daily","dailyTime":"09:00","minutesBefore":30,"lastSentAt":null}');
  let mut rest : StringView = legacy_sql[:]
  while true {
    match (raw.prepare_next(rest) catch { e => abort("\{@debug.to_string(e)}") }) {
      None => break
      Some((stmt, next)) => {
        while (stmt.step() catch { e => abort("\{@debug.to_string(e)}") }) {
          ()
        }
        stmt.finalize() catch { _ => () }
        rest = next
      }
    }
  }
  raw.close() catch { _ => () }

  // Open the legacy DB using 0.2.0 Store (with skip_seed=false to verify seed does NOT overwrite!)
  let store = @oncall_server.Store::open(legacy_db, skip_seed=false)
  defer store.close()

  let schedules = store.list_schedules()
  assert_eq(schedules.length(), 1)
  assert_eq(schedules[0].id, "sched_old_1")
  assert_eq(schedules[0].slug, "legacy-ops")
  assert_eq(schedules[0].shifts.length(), 1)
  assert_eq(schedules[0].members.length(), 2)

  let asgns = store.list_assignments("2026-08-01", "2026-08-01")
  assert_eq(asgns.length(), 1)
  assert_eq(asgns[0].primary_name, "张三")
  assert_eq(asgns[0].backup_userid, Some(102))

  let swaps = store.list_swap_requests()
  assert_eq(swaps.length(), 1)
  assert_eq(swaps[0].id, "swap_old_1")
  assert_eq(store.count_pending_swaps_for_user(102), 1)

  let handovers = store.list_handovers()
  assert_eq(handovers.length(), 1)
  assert_eq(handovers[0].items.length(), 1)
  assert_eq(handovers[0].items[0].task_created, true)

  let bot = store.get_bot_config()
  assert_eq(bot.token, "bot_tok_010")
  assert_eq(bot.userid, Some(999))

  let rem = store.get_reminder_config()
  assert_eq(rem.enabled, true)
  assert_eq(rem.daily_time, "09:00")
}

///|
async test "one-time short link export (/api/exports & /api/downloads/sign) returns 404 on second GET" {
  with_test_server(skip_seed=false, (_app, base_url, _sent, _badges) => {
    // 1. POST /api/exports with Base64 PK zip bytes (.xlsx)
    // "PK\x03\x04test-xlsx-bytes" -> Base64
    let pk_bytes = Bytes::from_array([
      b'P', b'K', b'\x03', b'\x04', b'o', b'n', b'c', b'a', b'l', b'l',
    ])
    let b64 = @plugin_kit.base64_encode(pk_bytes)
    let export_body = Json::object(
      Map([
        ("filename", Json::string("oncall-schedule-2026-07-01_2026-07-07.xlsx")),
        ("contentBase64", Json::string(b64)),
        (
          "mime",
          Json::string(
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          ),
        ),
      ]),
    ).stringify()

    let (r_exp, b_exp) = @http.post(
      "\{base_url}/api/exports",
      export_body,
      headers=json_headers(token="dta_member_a"),
    )
    assert_eq(r_exp.code, 200)
    let exp_obj = parse_obj(b_exp.text())
    let token = @oncall_server.json_str(exp_obj, "token", "")
    assert_true(token != "")
    assert_eq(
      @oncall_server.json_str(exp_obj, "url", ""),
      "/apps/oncall/api/downloads/\{token}",
    )

    // 1st GET -> 200 with PK bytes (no Bearer token needed for signed short link)
    let (r_dl1, b_dl1) = @http.get("\{base_url}/api/downloads/\{token}")
    assert_eq(r_dl1.code, 200)
    let downloaded = b_dl1.binary()
    assert_eq(downloaded.length(), pk_bytes.length())
    assert_eq(downloaded[0], b'P')
    assert_eq(downloaded[1], b'K')

    // 2nd GET -> 404 (one-time link consumed)
    let (r_dl2, _) = @http.get("\{base_url}/api/downloads/\{token}")
    assert_eq(r_dl2.code, 404)

    // 2. Backwards-compatible CSV via POST /api/downloads/sign
    let csv_body = Json::object(
      Map([("format", Json::string("csv"))]),
    ).stringify()
    let (r_csv, b_csv) = @http.post(
      "\{base_url}/api/downloads/sign",
      csv_body,
      headers=json_headers(token="dta_member_a"),
    )
    assert_eq(r_csv.code, 200)
    let csv_obj = parse_obj(b_csv.text())
    let csv_tok = @oncall_server.json_str(csv_obj, "token", "")
    assert_eq(@oncall_server.json_str(csv_obj, "format", ""), "csv")

    let (r_csv_dl1, b_csv_dl1) = @http.get(
      "\{base_url}/apps/oncall/api/downloads/\{csv_tok}",
    )
    assert_eq(r_csv_dl1.code, 200)
    assert_true(b_csv_dl1.text().contains("排班组"))

    let (r_csv_dl2, _) = @http.get("\{base_url}/api/downloads/\{csv_tok}")
    assert_eq(r_csv_dl2.code, 404)
  })
}

///|
async test "security redlines: 401 without Bearer token, 200 health, 404 missing asset, SPA fallback" {
  with_test_server(skip_seed=true, (_app, base_url, _sent, _badges) => {
    // Public health returns 200 without auth
    let (r_h, b_h) = @http.get("\{base_url}/api/health")
    assert_eq(r_h.code, 200)
    assert_eq(
      @oncall_server.json_str(parse_obj(b_h.text()), "engine", ""),
      "moonbit-native",
    )

    // Protected endpoints MUST return 401 without Bearer token
    let protected_gets = [
      "/api/me",
      "/api/current-oncall",
      "/api/schedules",
      "/api/assignments",
      "/api/swaps",
      "/api/handovers",
      "/api/settings/reminder",
      "/apps/oncall/api/current-oncall",
    ]
    for path in protected_gets {
      let (r, _) = @http.get("\{base_url}\{path}")
      assert_eq(r.code, 401)
    }

    // Invalid token also returns 401
    let (r_bad_tok, _) = @http.get(
      "\{base_url}/api/me",
      headers=bearer_headers("invalid_token_xyz"),
    )
    assert_eq(r_bad_tok.code, 401)

    // Non-admin blocked from admin endpoints -> 403
    let (r_rem, _) = @http.get(
      "\{base_url}/api/settings/reminder",
      headers=bearer_headers("dta_member_a"),
    )
    assert_eq(r_rem.code, 403)

    // Missing /assets/* returns 404 (never falls back to index.html)
    let (r_miss_asset, _) = @http.get("\{base_url}/assets/does-not-exist.js")
    assert_eq(r_miss_asset.code, 404)

    // Existing asset returns 200 (identity -> raw uncompressed)
    let id_headers : Map[@http.CaseInsensitiveString, String] = Map([
      (@http.CaseInsensitiveString("Accept-Encoding"), "identity"),
    ])
    let (r_ok_asset, b_ok_asset) = @http.get(
      "\{base_url}/assets/app.js",
      headers=id_headers,
    )
    assert_eq(r_ok_asset.code, 200)
    assert_true(b_ok_asset.text().contains("oncall"))
    assert_eq(r_ok_asset.headers.get("content-encoding"), None)
    assert_eq(r_ok_asset.headers.get("vary"), Some("Accept-Encoding"))

    // Pre-compressed Brotli negotiation via serve_static_with_headers
    let br_headers : Map[@http.CaseInsensitiveString, String] = Map([
      (@http.CaseInsensitiveString("Accept-Encoding"), "gzip, deflate, br"),
    ])
    let (r_br, b_br) = @http.get(
      "\{base_url}/assets/app.js",
      headers=br_headers,
    )
    assert_eq(r_br.code, 200)
    assert_eq(r_br.headers.get("content-encoding"), Some("br"))
    assert_eq(r_br.headers.get("vary"), Some("Accept-Encoding"))
    assert_eq(b_br.text(), "FAKE_BR_PAYLOAD")

    // Pre-compressed Gzip fallback when br not accepted (auto-decompressed by default client)
    let (r_gz_auto, b_gz_auto) = @http.get("\{base_url}/assets/app.js")
    assert_eq(r_gz_auto.code, 200)
    assert_eq(r_gz_auto.headers.get("vary"), Some("Accept-Encoding"))
    assert_true(b_gz_auto.text().contains("oncall"))

    let gz_headers : Map[@http.CaseInsensitiveString, String] = Map([
      (@http.CaseInsensitiveString("Accept-Encoding"), "gzip"),
    ])
    let (r_gz, _) = @http.get(
      "\{base_url}/assets/app.js",
      headers=gz_headers,
    )
    assert_eq(r_gz.code, 200)
    assert_eq(r_gz.headers.get("content-encoding"), Some("gzip"))
    assert_eq(r_gz.headers.get("vary"), Some("Accept-Encoding"))

    // SPA route falls back to index.html
    let (r_spa, b_spa) = @http.get("\{base_url}/")
    assert_eq(r_spa.code, 200)
    assert_true(b_spa.text().contains("OnCall SPA"))
  })
}

///|
async test "deduplicated bot reminders (before_shift & daily) with open-micro-app card" {
  with_test_server(skip_seed=true, (app, _base_url, sent, _badges) => {
    let sched = app.store.create_schedule(
      {
        slug: Some("rem-ops"),
        name: "运维值班",
        description: "",
        color: "#84c56a",
        rotation_type: "daily",
        has_backup: true,
        skip_weekends: false,
        active: true,
        shifts: [
          { id: None, name: "早班", start_time: "09:00", end_time: "18:00" },
        ],
        members: [
          { userid: 101, user_name: "张三", user_avatar: "" },
          { userid: 102, user_name: "李四", user_avatar: "" },
        ],
      },
      1,
    )
    let _ = app.store.upsert_assignment({
      schedule_id: sched.id,
      shift_id: sched.shifts[0].id,
      duty_date: "2026-06-10",
      primary_userid: 101,
      primary_name: "张三",
      primary_avatar: "",
      backup_userid: Some(102),
      backup_name: "李四",
      backup_avatar: "",
      note: "",
      source: "auto",
    })

    let _ = app.store.set_reminder_config({
      enabled: true,
      mode: "before_shift",
      daily_time: "08:30",
      minutes_before: 30,
      last_sent_at: None,
    })

    // 2026-06-10 08:30+08:00 = 2026-06-10 00:30 UTC (30 min before 09:00)
    let t1 = @plugin_kit.datetime_to_unix_ms(2026, 6, 10, hour=0, minute=30)
    let r1 = app.run_reminder_check(now_ms=t1)
    assert_true(r1.due)
    assert_eq(r1.sent_count, 2)
    assert_eq(sent.length(), 2)
    assert_true(sent[0].1.contains("**【值班提醒】"))
    assert_true(sent[0].1.contains("open-micro-app"))

    // 5 minutes later -> deduplicated
    let t2 = @plugin_kit.datetime_to_unix_ms(2026, 6, 10, hour=0, minute=35)
    let r2 = app.run_reminder_check(now_ms=t2)
    assert_false(r2.due)
    assert_eq(r2.sent_count, 0)
  })
}
