///|
/// Comprehensive unit & HTTP integration test suite for DooTask BI Insights backend.

///|
fn make_test_config(
  db_path : String,
  static_dir : String,
) -> @bi_insights_server.AppConfig {
  {
    db_path,
    static_dir,
    dootask_server: "http://127.0.0.1:9",
    app_id: "bi-insights",
    app_secret: "",
    version: @bi_insights_server.APP_VERSION,
    admin_user_ids: [1],
    overload_threshold: 3,
    stale_days: 7,
    sync_interval_minutes: 15,
    dev_bypass_auth: false,
  }
}

///|
fn make_task(
  task_id : Int32,
  project_id : Int32,
  name : String,
  p_level : Int32,
  assignee_ids : Array[Int32],
  created_at_ms : Int64,
  end_at_ms : Int64,
  complete_at_ms : Int64,
  updated_at_ms : Int64,
) -> @bi_insights_server.TaskRecord {
  {
    task_id,
    project_id,
    parent_id: 0,
    column_id: 1,
    column_name: "进行中",
    name,
    p_level,
    p_name: "",
    p_color: "",
    flow_item_name: "",
    owner_userid: if assignee_ids.is_empty() { 0 } else { assignee_ids[0] },
    assignee_ids,
    start_at_ms: created_at_ms,
    end_at_ms,
    complete_at_ms,
    created_at_ms,
    updated_at_ms,
    archived: false,
    deleted: false,
    synced_at_ms: updated_at_ms,
  }
}

///|
fn make_project(
  project_id : Int32,
  name : String,
  owner_userid : Int32,
  member_ids : Array[Int32],
  synced_at_ms : Int64,
) -> @bi_insights_server.ProjectRecord {
  {
    project_id,
    name,
    description: "",
    owner_userid,
    personal: false,
    archived: false,
    dialog_id: 0,
    member_ids,
    task_num: 0,
    task_complete: 0,
    created_at_ms: synced_at_ms - 30L * @bi_insights_server.DAY_MS,
    updated_at_ms: synced_at_ms,
    synced_at_ms,
  }
}

///|
async test "1. JSON parsing, SQLite WAL sync & permission boundary" {
  let tmp_dir = "/tmp/bi_insights_test_1_\{@plugin_kit.now_ms()}"
  @fs.mkdir(tmp_dir, permission=0o755, recursive=true, allow_exist=true)
  let app = @bi_insights_server.AppState::init(
    make_test_config("\{tmp_dir}/bi.db", tmp_dir),
  )
  defer app.close()

  assert_eq(app.store.journal_mode().to_lower(), "wal")

  let now_ms = @plugin_kit.datetime_to_unix_ms(2026, 12, 26, hour=10)
  let proj_a_json = @json.parse(
    "{\"id\":101,\"name\":\"核心交易升级\",\"desc\":\"Q4 交易重构\",\"owner_userid\":1,\"personal\":0,\"userid_list\":[1,2],\"task_num\":5,\"task_complete\":2,\"created_at\":\"2026-11-01 09:00:00\",\"updated_at\":\"2026-12-25 18:30:00\"}",
  )
  let proj_b_json = @json.parse(
    "{\"id\":102,\"name\":\"内部财务审计\",\"owner_userid\":1,\"personal\":0,\"userid_list\":[1],\"task_num\":2,\"task_complete\":0,\"created_at\":\"2026-12-01 09:00:00\",\"updated_at\":\"2026-12-25 10:00:00\"}",
  )

  let task_101_1 = @json.parse(
    "{\"id\":1001,\"project_id\":101,\"name\":\"支付回调幂等改造\",\"p_level\":1,\"p_name\":\"重要且紧急\",\"column_name\":\"开发中\",\"task_user\":[{\"userid\":2,\"owner\":1}],\"end_at\":\"2026-12-20 18:00:00\",\"created_at\":\"2026-12-10 10:00:00\",\"updated_at\":\"2026-12-15 10:00:00\"}",
  )
  let task_101_2 = @json.parse(
    "{\"id\":1002,\"project_id\":101,\"name\":\"对账报表优化\",\"p_level\":2,\"column_name\":\"已完成\",\"task_user\":[{\"userid\":2,\"owner\":1}],\"end_at\":\"2026-12-25 18:00:00\",\"complete_at\":\"2026-12-24 12:00:00\",\"created_at\":\"2026-12-18 09:00:00\",\"updated_at\":\"2026-12-24 12:00:00\"}",
  )
  let task_102_1 = @json.parse(
    "{\"id\":2001,\"project_id\":102,\"name\":\"年终成本核对\",\"p_level\":1,\"task_user\":[{\"userid\":1,\"owner\":1}],\"end_at\":\"2026-12-28 18:00:00\",\"created_at\":\"2026-12-20 09:00:00\",\"updated_at\":\"2026-12-25 11:00:00\"}",
  )

  let p_a = @bi_insights_server.parse_dootask_project_json(proj_a_json, now_ms).unwrap()
  assert_eq(p_a.project_id, 101)
  assert_eq(p_a.member_ids, [1, 2])
  let t1 = @bi_insights_server.parse_dootask_task_json(task_101_1, 101, now_ms).unwrap()
  assert_eq(t1.task_id, 1001)
  assert_eq(t1.owner_userid, 2)
  assert_eq(t1.assignee_ids, [2])
  assert_eq(@bi_insights_server.utc_ymd_from_ms(t1.end_at_ms), "2026-12-20")

  app.set_projects_raw_hook(
    Some(fn(_tok, is_adm) {
      if is_adm { [proj_a_json, proj_b_json] } else { [proj_a_json] }
    }),
  )
  app.set_tasks_raw_hook(
    Some(fn(_tok, pid) {
      if pid == 101 { [task_101_1, task_101_2] } else { [task_102_1] }
    }),
  )

  let run = app.sync_from_dootask(
    "tok_admin",
    trigger_type="manual",
    triggered_by=1,
    is_admin=true,
    now_ms~,
  )
  assert_eq(run.status, "success")
  assert_eq(run.projects_synced, 2)
  assert_eq(run.tasks_synced, 3)

  let admin_projects = app.store.list_visible_projects(1, true)
  assert_eq(admin_projects.length(), 2)
  let user2_projects = app.store.list_visible_projects(2, false)
  assert_eq(user2_projects.length(), 1)
  assert_eq(user2_projects[0].project_id, 101)
  let user99_projects = app.store.list_visible_projects(99, false)
  assert_eq(user99_projects.length(), 0)

  let snaps = app.store.list_snapshots([101], "2026-12-20", "2026-12-26")
  assert_eq(snaps.length(), 1)
  assert_eq(snaps[0].snap_date, "2026-12-26")
  assert_eq(snaps[0].overdue_tasks, 1)
}

///|
test "2. Project health traffic light (green/yellow/red) & score calculation" {
  let day = @bi_insights_server.DAY_MS
  let now_ms = @plugin_kit.datetime_to_unix_ms(2026, 12, 26, hour=12)

  let p_green = make_project(1, "健康项目", 1, [1, 2], now_ms)
  let green_tasks = [
    make_task(1, 1, "T1", 2, [1], now_ms - 5L * day, now_ms + 3L * day, 0L, now_ms - day),
    make_task(2, 1, "T2", 3, [2], now_ms - 6L * day, now_ms - day, now_ms - 2L * day, now_ms - 2L * day),
    make_task(3, 1, "T3", 2, [1], now_ms - 4L * day, now_ms + 2L * day, now_ms - day, now_ms - day),
  ]
  let h_green = @bi_insights_server.compute_project_health(
    p_green,
    green_tasks,
    now_ms,
    7,
  )
  assert_eq(h_green.health_status, "green")
  assert_true(h_green.health_score >= 85)
  assert_eq(h_green.on_time_rate, 100.0)

  let p_yellow = make_project(2, "警戒项目", 1, [1, 2], now_ms)
  let yellow_tasks = [
    make_task(11, 2, "Y1", 3, [1], now_ms - 10L * day, now_ms - 2L * day, 0L, now_ms - day),
    make_task(12, 2, "Y2", 3, [1], now_ms - 5L * day, now_ms + 5L * day, 0L, now_ms - day),
    make_task(13, 2, "Y3", 3, [2], now_ms - 4L * day, now_ms + 6L * day, 0L, now_ms - day),
    make_task(14, 2, "Y4", 3, [2], now_ms - 3L * day, now_ms + 7L * day, 0L, now_ms - day),
  ]
  let h_yellow = @bi_insights_server.compute_project_health(
    p_yellow,
    yellow_tasks,
    now_ms,
    7,
  )
  assert_eq(h_yellow.health_status, "yellow")
  assert_eq(h_yellow.overdue_tasks, 1)

  let p_red = make_project(3, "红灯项目", 1, [1], now_ms)
  let red_tasks = [
    make_task(21, 3, "R1", 1, [1], now_ms - 20L * day, now_ms - 5L * day, 0L, now_ms - 12L * day),
    make_task(22, 3, "R2", 1, [1], now_ms - 18L * day, now_ms - 3L * day, 0L, now_ms - 10L * day),
    make_task(23, 3, "R3", 2, [1], now_ms - 15L * day, now_ms - day, 0L, now_ms - 9L * day),
  ]
  let h_red = @bi_insights_server.compute_project_health(
    p_red,
    red_tasks,
    now_ms,
    7,
  )
  assert_eq(h_red.health_status, "red")
  assert_true(h_red.health_score < 50)
  assert_eq(h_red.overdue_tasks, 3)
  assert_eq(h_red.stale_tasks, 3)
}

///|
test "3. Delivery trend (7d/30d real dates, zero 1970) & on-time rate" {
  let day = @bi_insights_server.DAY_MS
  let now_ms = @plugin_kit.datetime_to_unix_ms(2026, 12, 26, hour=12)
  let tasks = [
    make_task(1, 10, "A", 1, [1], now_ms - 6L * day, now_ms - day, now_ms - 2L * day, now_ms - 2L * day),
    make_task(2, 10, "B", 2, [2], now_ms - 5L * day, now_ms - 3L * day, now_ms - day, now_ms - day),
    make_task(3, 10, "C", 3, [1], now_ms, now_ms + 5L * day, 0L, now_ms),
  ]

  let trend7 = @bi_insights_server.compute_delivery_trend(
    tasks,
    [],
    now_ms,
    "7d",
    "",
    "",
  )
  assert_eq(trend7.days, 7)
  assert_eq(trend7.points.length(), 7)
  assert_eq(trend7.start_date, "2026-12-20")
  assert_eq(trend7.end_date, "2026-12-26")
  assert_eq(trend7.total_created, 3)
  assert_eq(trend7.total_completed, 2)
  assert_eq(trend7.on_time_completed, 1)
  assert_eq(trend7.completed_with_due, 2)
  assert_eq(trend7.on_time_rate, 50.0)
  for pt in trend7.points {
    assert_true(!pt.date.has_prefix("1970-"))
    assert_true(pt.date.has_prefix("2026-12-"))
  }

  let trend30 = @bi_insights_server.compute_delivery_trend(
    tasks,
    [],
    now_ms,
    "30d",
    "",
    "",
  )
  assert_eq(trend30.days, 30)
  assert_eq(trend30.points.length(), 30)
  assert_eq(trend30.start_date, "2026-11-27")
  assert_eq(trend30.end_date, "2026-12-26")
  for pt in trend30.points {
    assert_true(!pt.date.has_prefix("1970-"))
  }
}

///|
test "4. Member workload overload detection & stale/overdue risk penetration" {
  let day = @bi_insights_server.DAY_MS
  let now_ms = @plugin_kit.datetime_to_unix_ms(2026, 12, 26, hour=12)
  let tasks = [
    make_task(1, 100, "超载任务1", 1, [10], now_ms - 12L * day, now_ms - 2L * day, 0L, now_ms - 9L * day),
    make_task(2, 100, "超载任务2", 2, [10], now_ms - 5L * day, now_ms + 3L * day, 0L, now_ms - day),
    make_task(3, 101, "超载任务3", 3, [10], now_ms - 4L * day, now_ms + 4L * day, 0L, now_ms - day),
    make_task(4, 101, "超载任务4", 1, [10], now_ms - 3L * day, now_ms + 5L * day, 0L, now_ms - day),
    make_task(5, 100, "停滞任务", 3, [20], now_ms - 14L * day, now_ms + 10L * day, 0L, now_ms - 10L * day),
    make_task(6, 100, "近期完成", 2, [20], now_ms - 5L * day, now_ms, now_ms - 2L * day, now_ms - 2L * day),
  ]

  let workload = @bi_insights_server.compute_member_workload(tasks, now_ms, 3, 7)
  assert_eq(workload.length(), 2)
  assert_eq(workload[0].userid, 10)
  assert_eq(workload[0].in_progress_count, 4)
  assert_eq(workload[0].overdue_count, 1)
  assert_eq(workload[0].high_priority_count, 3)
  assert_eq(workload[0].project_count, 2)
  assert_eq(workload[0].is_overloaded, true)

  assert_eq(workload[1].userid, 20)
  assert_eq(workload[1].in_progress_count, 1)
  assert_eq(workload[1].completed_last_7d_count, 1)
  assert_eq(workload[1].is_overloaded, false)

  let pnames : Map[Int32, String] = Map([(100, "核心平台"), (101, "移动客户端")])
  let risks = @bi_insights_server.compute_risk_tasks(tasks, pnames, now_ms, 7)
  assert_eq(risks.length(), 2)
  assert_eq(risks[0].task_id, 1)
  assert_eq(risks[0].risk_type, "both")
  assert_eq(risks[0].is_overdue, true)
  assert_eq(risks[0].is_stale, true)
  assert_eq(risks[0].overdue_days, 2)
  assert_eq(risks[0].stale_days, 9)

  assert_eq(risks[1].task_id, 5)
  assert_eq(risks[1].risk_type, "stale")
  assert_eq(risks[1].is_overdue, false)
  assert_eq(risks[1].is_stale, true)
  assert_eq(risks[1].stale_days, 10)
}

///|
async test "5. Saved views CRUD, weekly report Markdown & scheduled dispatch" {
  let day = @bi_insights_server.DAY_MS
  let tmp_dir = "/tmp/bi_insights_test_5_\{@plugin_kit.now_ms()}"
  @fs.mkdir(tmp_dir, permission=0o755, recursive=true, allow_exist=true)
  let app = @bi_insights_server.AppState::init(
    make_test_config("\{tmp_dir}/bi.db", tmp_dir),
  )
  defer app.close()

  let v1 = app.store.create_saved_view(
    1,
    "核心产研 14 天视图",
    is_shared=true,
    project_ids=[101, 102],
    date_range_preset="14d",
    group_by="member",
  )
  let v2 = app.store.create_saved_view(
    2,
    "我的私有看板",
    is_shared=false,
    project_ids=[101],
    date_range_preset="7d",
  )
  assert_eq(app.store.list_saved_views(1).length(), 1)
  assert_eq(app.store.list_saved_views(2).length(), 2)
  let updated = app.store
    .update_saved_view(v1.id, name="核心产研 30 天视图", date_range_preset="30d")
    .unwrap()
  assert_eq(updated.name, "核心产研 30 天视图")
  assert_eq(updated.date_range_preset, "30d")
  assert_eq(app.store.delete_saved_view(v2.id), true)
  assert_eq(app.store.list_saved_views(2).length(), 1)

  let now_ms = @plugin_kit.datetime_to_unix_ms(2026, 12, 25, hour=9, minute=0)
  let p1 = make_project(101, "交易中台", 1, [1, 2], now_ms)
  app.store.upsert_project(p1)
  app.store.upsert_task(
    make_task(501, 101, "核心对账逾期", 1, [2], now_ms - 15L * day, now_ms - 4L * day, 0L, now_ms - 10L * day),
  )

  let sched = app.store.create_weekly_schedule(
    "PMO 管理周报",
    1,
    enabled=true,
    day_of_week=5,
    send_time="17:00",
    target_dialog_ids=[888],
    project_ids=[101],
  )
  let sent_msgs : Array[(String, Int32, String)] = []
  app.set_message_hook(
    Some(fn(kind, target_id, md) {
      sent_msgs.push((kind, target_id, md))
      (true, "")
    }),
  )

  let dispatched = app.run_weekly_report_tick(now_ms~)
  assert_eq(dispatched, 1)
  assert_eq(sent_msgs.length(), 1)
  assert_eq(sent_msgs[0].0, "group")
  assert_eq(sent_msgs[0].1, 888)
  assert_true(sent_msgs[0].2.contains("【跨项目效能周报】PMO 管理周报"))
  assert_true(sent_msgs[0].2.contains("交易中台"))
  assert_true(sent_msgs[0].2.contains("open-micro-app"))

  let dispatched2 = app.run_weekly_report_tick(now_ms~)
  assert_eq(dispatched2, 0)
  assert_eq(app.store.delete_weekly_schedule(sched.id), true)
}

///|
async test "6. HTTP integration: 401 auth guard, analytics APIs, 60s export link & .br/.gz static serving" {
  let tmp_dir = "/tmp/bi_insights_test_6_\{@plugin_kit.now_ms()}"
  let pub_dir = "\{tmp_dir}/public"
  let assets_dir = "\{pub_dir}/assets"
  @fs.mkdir(assets_dir, permission=0o755, recursive=true, allow_exist=true)

  @fs.write_file(
    "\{pub_dir}/index.html",
    "<!doctype html><html><body>BI</body></html>",
  )
  @fs.write_file("\{assets_dir}/app.js", "console.log('plain');")
  @fs.write_file("\{assets_dir}/app.js.br", "fake-br-payload")
  @fs.write_file("\{assets_dir}/app.js.gz", "fake-gz-payload")

  let app = @bi_insights_server.AppState::init(
    make_test_config("\{tmp_dir}/bi.db", pub_dir),
  )
  defer app.close()
  app.set_auth_hook(
    Some(fn(tok) {
      if tok == "valid_admin" {
        Some({
          userid: 1,
          nickname: "PMO Admin",
          email: "pmo@example.com",
          avatar: "",
          is_admin: true,
          token: tok,
        })
      } else {
        None
      }
    }),
  )

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  defer srv.close()
  let port = srv.addr.port()
  let base = "http://127.0.0.1:\{port}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))

    // 1. /api/health returns 200 without auth
    let (h_resp, h_body) = @http.get("\{base}/api/health")
    assert_eq(h_resp.code, 200)
    assert_true(h_body.text().contains("moonbit-native"))

    // 2. /api/me without Bearer token returns 401
    let (unauth_resp, _) = @http.get("\{base}/api/me")
    assert_eq(unauth_resp.code, 401)

    // 3. /api/me with valid Bearer token returns 200
    let auth_headers : Map[@http.CaseInsensitiveString, String] = Map([
      (@http.CaseInsensitiveString("Authorization"), "Bearer valid_admin"),
    ])
    let (me_resp, me_body) = @http.get("\{base}/api/me", headers=auth_headers)
    assert_eq(me_resp.code, 200)
    assert_true(me_body.text().contains("PMO Admin"))

    // 4. GET /api/analytics/overview returns 200
    let (ov_resp, ov_body) = @http.get(
      "\{base}/apps/bi-insights/api/analytics/overview?range=7d",
      headers=auth_headers,
    )
    assert_eq(ov_resp.code, 200)
    assert_true(ov_body.text().contains("\"kpi\""))

    // 5. POST /api/exports -> 60s one-time download short link (1st GET 200, 2nd GET 404)
    let b64 = @plugin_kit.base64_encode(
      @utf8.encode("PK\u{0003}\u{0004}xlsx-bytes"),
    )
    let exp_payload = "{\"filename\":\"bi-report.xlsx\",\"contentBase64\":\"\{b64}\"}"
    let post_headers : Map[@http.CaseInsensitiveString, String] = Map([
      (@http.CaseInsensitiveString("Authorization"), "Bearer valid_admin"),
      (@http.CaseInsensitiveString("Content-Type"), "application/json"),
    ])
    let (exp_resp, exp_body) = @http.post(
      "\{base}/apps/bi-insights/api/exports",
      exp_payload,
      headers=post_headers,
    )
    assert_eq(exp_resp.code, 200)
    let exp_json = @json.parse(exp_body.text())
    let dl_url = match exp_json {
      Object(m) => @bi_insights_server.json_str(m, "url", "")
      _ => ""
    }
    assert_true(dl_url.has_prefix("/apps/bi-insights/api/downloads/"))

    let (dl1_resp, dl1_body) = @http.get("\{base}\{dl_url}")
    assert_eq(dl1_resp.code, 200)
    assert_true(dl1_body.text().contains("xlsx-bytes"))

    let (dl2_resp, _) = @http.get("\{base}\{dl_url}")
    assert_eq(dl2_resp.code, 404)

    // 6. Static serving: Accept-Encoding: br -> Content-Encoding: br + Vary: Accept-Encoding
    let (br_resp, br_body) = @http.get(
      "\{base}/apps/bi-insights/assets/app.js",
      headers=Map([
        (@http.CaseInsensitiveString("Accept-Encoding"), "gzip, deflate, br"),
      ]),
    )
    assert_eq(br_resp.code, 200)
    assert_eq(
      br_resp.headers.get(@http.CaseInsensitiveString("content-encoding")),
      Some("br"),
    )
    assert_eq(
      br_resp.headers.get(@http.CaseInsensitiveString("vary")),
      Some("Accept-Encoding"),
    )
    assert_eq(br_body.text(), "fake-br-payload")

    // 7. Static serving: Accept-Encoding: gzip -> Content-Encoding: gzip
    let (gz_resp, gz_body) = @http.get(
      "\{base}/assets/app.js",
      headers=Map([(@http.CaseInsensitiveString("Accept-Encoding"), "gzip")]),
    )
    assert_eq(gz_resp.code, 200)
    assert_eq(
      gz_resp.headers.get(@http.CaseInsensitiveString("content-encoding")),
      Some("gzip"),
    )
    assert_eq(gz_body.text(), "fake-gz-payload")

    // 8. Missing fingerprinted asset returns 404
    let (miss_resp, _) = @http.get("\{base}/assets/missing.js")
    assert_eq(miss_resp.code, 404)
  })
}

///|
test "team-only scope excludes personal projects and purges cached personal rows" {
  let store = @bi_insights_server.Store::open(":memory:")
  defer store.close()
  let team_proj : @bi_insights_server.ProjectRecord = {
    project_id: 101,
    name: "核心研发项目",
    description: "",
    owner_userid: 1,
    personal: false,
    archived: false,
    dialog_id: 0,
    member_ids: [1, 2],
    task_num: 1,
    task_complete: 0,
    created_at_ms: 1700000000000L,
    updated_at_ms: 1700000000000L,
    synced_at_ms: 1700000000000L,
  }
  let personal_proj : @bi_insights_server.ProjectRecord = {
    project_id: 202,
    name: "个人项目",
    description: "",
    owner_userid: 2,
    personal: true,
    archived: false,
    dialog_id: 0,
    member_ids: [2],
    task_num: 1,
    task_complete: 0,
    created_at_ms: 1700000000000L,
    updated_at_ms: 1700000000000L,
    synced_at_ms: 1700000000000L,
  }
  store.upsert_project(team_proj)
  store.upsert_project(personal_proj)
  store.grant_project_member_access(101, [1, 2], 1700000000000L)
  store.grant_project_member_access(202, [2], 1700000000000L)

  // Query layer filters personal projects even before purge
  let admin_before = store.list_visible_projects(1, true)
  assert_eq(admin_before.length(), 1)
  assert_eq(admin_before[0].project_id, 101)
  let user_before = store.list_visible_projects(2, false)
  assert_eq(user_before.length(), 1)
  assert_eq(user_before[0].project_id, 101)

  // Purge removes cached personal project rows completely
  store.purge_personal_projects()
  assert_true(store.get_project_by_id(202) is None)
  assert_true(store.get_project_by_id(101) is Some(_))
}
