///|
/// Comprehensive unit & HTTP integration test suite for DooTask Project Gantt backend.

///|
fn make_test_config(
  db_path : String,
  static_dir : String,
) -> @gantt_server.AppConfig {
  {
    db_path,
    static_dir,
    dootask_server: "http://127.0.0.1:9",
    app_id: "gantt",
    app_secret: "",
    version: @gantt_server.APP_VERSION,
    admin_user_ids: [1],
    default_scale: "week",
    dev_bypass_auth: false,
  }
}

///|
fn make_task(
  task_id : Int32,
  project_id : Int32,
  name : String,
  assignee_ids : Array[Int32],
  start_at_ms : Int64,
  end_at_ms : Int64,
  complete_at_ms? : Int64 = 0L,
) -> @gantt_server.TaskRecord {
  {
    task_id,
    project_id,
    parent_id: 0,
    column_id: 10,
    column_name: "研发中",
    name,
    p_level: 1,
    p_name: "高",
    p_color: "#f04a4a",
    flow_item_name: "进行中",
    owner_userid: if assignee_ids.is_empty() { 0 } else { assignee_ids[0] },
    assignee_ids,
    start_at_ms,
    end_at_ms,
    complete_at_ms,
    created_at_ms: start_at_ms,
    updated_at_ms: start_at_ms,
    sort: task_id,
    synced_at_ms: start_at_ms,
  }
}

///|
fn ymd_ms(y : Int32, mo : Int32, d : Int32) -> Int64 {
  @plugin_kit.datetime_to_unix_ms(y, mo, d)
}

///|
async test "1. Task/project/column JSON parsing, ms-safe formatting & SQLite WAL" {
  let tmp_dir = "/tmp/gantt_test_1_\{@plugin_kit.now_ms()}"
  @fs.mkdir(tmp_dir, permission=0o755, recursive=true, allow_exist=true)
  let app = @gantt_server.AppState::init(
    make_test_config("\{tmp_dir}/gantt.db", tmp_dir),
  )
  defer app.close()

  assert_eq(app.store.journal_mode().to_lower(), "wal")

  let now_ms = @plugin_kit.datetime_to_unix_ms(2026, 12, 26, hour=10)
  assert_eq(@gantt_server.format_opt_ymd_ms(now_ms), "2026-12-26")
  assert_eq(@gantt_server.format_dootask_times_str(now_ms), "2026-12-26 10:00")

  let proj_json = @json.parse(
    "{\"id\":101,\"name\":\"新一代支付网关\",\"desc\":\"核心重构\",\"owner_userid\":1,\"userid_list\":[1,2],\"task_num\":8,\"task_complete\":3,\"created_at\":\"2026-11-01 09:00:00\",\"updated_at\":\"2026-12-25 18:00:00\"}",
  )
  let proj = @gantt_server.parse_dootask_project_json(proj_json, now_ms).unwrap()
  assert_eq(proj.project_id, 101)
  assert_eq(proj.name, "新一代支付网关")
  assert_eq(proj.member_ids.length(), 2)

  let col_json = @json.parse(
    "{\"id\":10,\"project_id\":101,\"name\":\"核心开发\",\"color\":\"#84c56a\",\"sort\":1}",
  )
  let col = @gantt_server.parse_dootask_column_json(col_json, 101, now_ms).unwrap()
  assert_eq(col.column_id, 10)
  assert_eq(col.name, "核心开发")

  let task_json = @json.parse(
    "{\"id\":501,\"project_id\":101,\"parent_id\":0,\"column_id\":10,\"column_name\":\"核心开发\",\"name\":\"账务清分服务\",\"p_level\":1,\"start_at\":\"2026-12-20 09:00:00\",\"end_at\":\"2026-12-24 18:00:00\",\"task_user\":[{\"userid\":2,\"owner\":1},{\"userid\":3,\"owner\":1}]}",
  )
  let task = @gantt_server.parse_dootask_task_json(task_json, 101, now_ms).unwrap()
  assert_eq(task.task_id, 501)
  assert_eq(task.assignee_ids.length(), 2)
  assert_eq(@gantt_server.format_opt_ymd_ms(task.start_at_ms), "2026-12-20")
  assert_eq(@gantt_server.format_opt_ymd_ms(task.end_at_ms), "2026-12-24")
  assert_eq(@gantt_server.duration_days_inclusive(task.start_at_ms, task.end_at_ms), 5)

  // Unscheduled task (no start/end)
  let unsched_json = @json.parse(
    "{\"id\":502,\"project_id\":101,\"column_id\":10,\"name\":\"待排期压测\",\"start_at\":\"\",\"end_at\":\"\"}",
  )
  let unsched = @gantt_server.parse_dootask_task_json(unsched_json, 101, now_ms).unwrap()
  assert_eq(unsched.start_at_ms, 0L)
  assert_eq(unsched.end_at_ms, 0L)
}

///|
test "2. Member resource swimlanes & daily schedule conflict detection" {
  let now_ms = ymd_ms(2026, 12, 26)
  // User 2 has 3 tasks: T1 [Dec 1..5], T2 [Dec 3..7] (overlaps T1 on Dec 3..5), T3 [Dec 4..4] (3 parallel on Dec 4!)
  // User 3 has 2 non-overlapping tasks: T4 [Dec 1..3], T5 [Dec 5..7]
  let t1 = make_task(1, 101, "需求评审", [2], ymd_ms(2026, 12, 1), ymd_ms(2026, 12, 5))
  let t2 = make_task(2, 101, "接口开发", [2], ymd_ms(2026, 12, 3), ymd_ms(2026, 12, 7))
  let t3 = make_task(3, 102, "跨项目联调", [2], ymd_ms(2026, 12, 4), ymd_ms(2026, 12, 4))
  let t4 = make_task(4, 101, "UI 设计", [3], ymd_ms(2026, 12, 1), ymd_ms(2026, 12, 3))
  let t5 = make_task(5, 101, "交互验收", [3], ymd_ms(2026, 12, 5), ymd_ms(2026, 12, 7))

  let lanes = @gantt_server.compute_member_schedules([t1, t2, t3, t4, t5], now_ms)
  assert_eq(lanes.length(), 2)

  // Conflicting member (user 2) sorted first
  let u2 = lanes[0]
  assert_eq(u2.userid, 2)
  assert_true(u2.has_conflict)
  assert_eq(u2.max_parallel, 3)
  assert_eq(u2.lane_count, 3)
  assert_eq(u2.conflict_days, 3) // Dec 3, Dec 4, Dec 5
  assert_eq(u2.scheduled_days, 7) // Dec 1..7

  // Non-conflicting member (user 3)
  let u3 = lanes[1]
  assert_eq(u3.userid, 3)
  assert_false(u3.has_conflict)
  assert_eq(u3.max_parallel, 1)
  assert_eq(u3.lane_count, 1)
  assert_eq(u3.conflict_days, 0)
  assert_eq(u3.scheduled_days, 6) // Dec 1..3 (3d) + Dec 5..7 (3d)
}

///|
test "3. Dependency cycle detection (DFS) & Critical Path Method (CPM)" {
  let dep1 : @gantt_server.DependencyRecord = {
    id: "d1",
    project_id: 101,
    predecessor_task_id: 1,
    successor_task_id: 2,
    dep_type: "FS",
    lag_days: 0,
    created_by: 1,
    created_at_ms: 1000L,
  }
  let dep2 : @gantt_server.DependencyRecord = {
    id: "d2",
    project_id: 101,
    predecessor_task_id: 2,
    successor_task_id: 3,
    dep_type: "FS",
    lag_days: 0,
    created_by: 1,
    created_at_ms: 1000L,
  }
  let existing = [dep1, dep2]

  // Self-loop detected
  assert_true(@gantt_server.detect_dependency_cycle(existing, 1, 1) is Some(_))
  // Direct reverse edge detected (2 -> 1)
  assert_true(@gantt_server.detect_dependency_cycle(existing, 2, 1) is Some(_))
  // Transitive 3-node cycle detected (3 -> 1)
  assert_true(@gantt_server.detect_dependency_cycle(existing, 3, 1) is Some(_))
  // Valid acyclic edge (1 -> 4)
  assert_true(@gantt_server.detect_dependency_cycle(existing, 1, 4) is None)

  // CPM test:
  // Critical branch: T1 (4d: Dec 1..4) -> T2 (5d: Dec 5..9) -> T3 (3d: Dec 10..12) => total 12d
  // Slack branch: T4 (2d: Dec 1..2) -> T3 (Dec 10..12) => T4 has slack = 7 days!
  let t1 = make_task(1, 101, "T1", [1], ymd_ms(2026, 12, 1), ymd_ms(2026, 12, 4))
  let t2 = make_task(2, 101, "T2", [1], ymd_ms(2026, 12, 5), ymd_ms(2026, 12, 9))
  let t3 = make_task(3, 101, "T3", [1], ymd_ms(2026, 12, 10), ymd_ms(2026, 12, 12))
  let t4 = make_task(4, 101, "T4-Parallel", [2], ymd_ms(2026, 12, 1), ymd_ms(2026, 12, 2))
  let dep3 : @gantt_server.DependencyRecord = {
    id: "d3",
    project_id: 101,
    predecessor_task_id: 4,
    successor_task_id: 3,
    dep_type: "FS",
    lag_days: 0,
    created_by: 1,
    created_at_ms: 1000L,
  }
  let cpm = @gantt_server.compute_critical_path([t1, t2, t3, t4], [dep1, dep2, dep3])
  assert_eq(cpm.project_span_days, 12)
  assert_true(cpm.critical_task_ids.contains(1))
  assert_true(cpm.critical_task_ids.contains(2))
  assert_true(cpm.critical_task_ids.contains(3))
  assert_false(cpm.critical_task_ids.contains(4))
  assert_eq(cpm.slack_days_by_task.get(4).unwrap_or(-1), 7)
  assert_true(cpm.critical_dependency_ids.contains("d1"))
  assert_true(cpm.critical_dependency_ids.contains("d2"))
  assert_false(cpm.critical_dependency_ids.contains("d3"))
}

///|
test "4. Cascade shift propagation (FS/SS/FF) & Baseline variance calculation" {
  // T1: Dec 1..3 (3d) --FS--> T2: Dec 4..6 (3d) --SS(+1d)--> T3: Dec 5..7 (3d)
  let t1 = make_task(1, 101, "架构设计", [1], ymd_ms(2026, 12, 1), ymd_ms(2026, 12, 3))
  let t2 = make_task(2, 101, "后端开发", [2], ymd_ms(2026, 12, 4), ymd_ms(2026, 12, 6))
  let t3 = make_task(3, 101, "前端联调", [3], ymd_ms(2026, 12, 5), ymd_ms(2026, 12, 7))
  let d12 : @gantt_server.DependencyRecord = {
    id: "d12",
    project_id: 101,
    predecessor_task_id: 1,
    successor_task_id: 2,
    dep_type: "FS",
    lag_days: 0,
    created_by: 1,
    created_at_ms: 1000L,
  }
  let d23 : @gantt_server.DependencyRecord = {
    id: "d23",
    project_id: 101,
    predecessor_task_id: 2,
    successor_task_id: 3,
    dep_type: "SS",
    lag_days: 1,
    created_by: 1,
    created_at_ms: 1000L,
  }

  // Delay T1 by 4 days -> Dec 5..7
  // T2 must start Dec 8..10 (+4 days), T3 (SS + 1d from T2) must start Dec 9..11 (+4 days)
  let shifts = @gantt_server.compute_cascade_shifts(
    [t1, t2, t3],
    [d12, d23],
    1,
    ymd_ms(2026, 12, 5),
    ymd_ms(2026, 12, 7),
  )
  assert_eq(shifts.length(), 2)
  assert_eq(shifts[0].task_id, 2)
  assert_eq(@gantt_server.format_opt_ymd_ms(shifts[0].new_start_at_ms), "2026-12-08")
  assert_eq(@gantt_server.format_opt_ymd_ms(shifts[0].new_end_at_ms), "2026-12-10")
  assert_eq(shifts[0].delta_days, 4)
  assert_eq(shifts[1].task_id, 3)
  assert_eq(@gantt_server.format_opt_ymd_ms(shifts[1].new_start_at_ms), "2026-12-09")
  assert_eq(@gantt_server.format_opt_ymd_ms(shifts[1].new_end_at_ms), "2026-12-11")
  assert_eq(shifts[1].delta_days, 4)

  // Baseline variance check
  let bl : @gantt_server.BaselineRecord = {
    id: "bl_1",
    name: "Q4 初始基线",
    note: "",
    project_ids: [101],
    task_count: 3,
    created_by: 1,
    created_by_name: "Admin",
    created_at_ms: ymd_ms(2026, 12, 1),
  }
  let items : Array[@gantt_server.BaselineItemRecord] = [
    { baseline_id: "bl_1", task_id: 1, project_id: 101, task_name: "架构设计", start_at_ms: ymd_ms(2026, 12, 1), end_at_ms: ymd_ms(2026, 12, 3) },
    { baseline_id: "bl_1", task_id: 2, project_id: 101, task_name: "后端开发", start_at_ms: ymd_ms(2026, 12, 4), end_at_ms: ymd_ms(2026, 12, 6) },
    { baseline_id: "bl_1", task_id: 3, project_id: 101, task_name: "前端联调", start_at_ms: ymd_ms(2026, 12, 5), end_at_ms: ymd_ms(2026, 12, 7) },
  ]
  let cur_tasks = [
    make_task(1, 101, "架构设计", [1], ymd_ms(2026, 12, 1), ymd_ms(2026, 12, 6)), // +3d delayed
    make_task(2, 101, "后端开发", [2], ymd_ms(2026, 12, 4), ymd_ms(2026, 12, 5)), // -1d ahead
    make_task(3, 101, "前端联调", [3], ymd_ms(2026, 12, 5), ymd_ms(2026, 12, 7)), // 0d on-track
  ]
  let (diffs, summary) = @gantt_server.compute_baseline_diffs(bl, items, cur_tasks)
  assert_eq(summary.compared_count, 3)
  assert_eq(summary.delayed_count, 1)
  assert_eq(summary.ahead_count, 1)
  assert_eq(summary.on_track_count, 1)
  assert_eq(summary.max_delay_days, 3)
  assert_eq(diffs.get(1).unwrap().end_delta_days, 3)
  assert_eq(diffs.get(2).unwrap().end_delta_days, -1)
  assert_eq(diffs.get(3).unwrap().end_delta_days, 0)
}

///|
async test "5. HTTP E2E: 401 auth, batch write-back, 409 cycle, share isolation/password, 60s shortlink, .br/.gz static" {
  let tmp_dir = "/tmp/gantt_test_http_\{@plugin_kit.now_ms()}"
  let pub_dir = "\{tmp_dir}/public"
  @fs.mkdir("\{pub_dir}/assets", permission=0o755, recursive=true, allow_exist=true)

  // Write dummy static asset + .br + .gz to test precompressed serving
  @fs.write_file("\{pub_dir}/index.html", "<!doctype html><html><body>gantt</body></html>")
  @fs.write_file("\{pub_dir}/assets/app.js", "console.log('gantt-static-ok');")
  @fs.write_file("\{pub_dir}/assets/app.js.br", "FAKE_BROTLI_PAYLOAD")
  @fs.write_file("\{pub_dir}/assets/app.js.gz", "FAKE_GZIP_PAYLOAD")

  let app = @gantt_server.AppState::init(
    make_test_config("\{tmp_dir}/gantt.db", pub_dir),
  )
  defer app.close()

  app.set_auth_hook(Some(fn(tok) {
    if tok == "tok-admin" {
      Some({
        userid: 1,
        nickname: "PMO Admin",
        email: "admin@secret.local",
        avatar: "",
        is_admin: true,
        token: tok,
      })
    } else if tok == "tok-user2" {
      Some({
        userid: 2,
        nickname: "Alice",
        email: "alice@secret.local",
        avatar: "",
        is_admin: false,
        token: tok,
      })
    } else {
      None
    }
  }))

  let proj101 = @json.parse(
    "{\"id\":101,\"name\":\"公开交付项目\",\"owner_userid\":1,\"userid_list\":[1,2],\"task_num\":2,\"task_complete\":0}",
  )
  let proj102 = @json.parse(
    "{\"id\":102,\"name\":\"内部机密项目\",\"owner_userid\":1,\"userid_list\":[1],\"task_num\":1,\"task_complete\":0}",
  )
  let col101 = @json.parse("{\"id\":1011,\"project_id\":101,\"name\":\"执行中\",\"sort\":1}")
  let col102 = @json.parse("{\"id\":1021,\"project_id\":102,\"name\":\"执行中\",\"sort\":1}")
  let t1001 = @json.parse("{\"id\":1001,\"project_id\":101,\"column_id\":1011,\"name\":\"里程碑方案\",\"start_at\":\"2026-12-01 09:00:00\",\"end_at\":\"2026-12-05 18:00:00\",\"task_user\":[{\"userid\":2,\"owner\":1}]}")
  let t1002 = @json.parse("{\"id\":1002,\"project_id\":101,\"column_id\":1011,\"name\":\"核心实现\",\"start_at\":\"2026-12-06 09:00:00\",\"end_at\":\"2026-12-10 18:00:00\",\"task_user\":[{\"userid\":2,\"owner\":1}]}")
  let t2001 = @json.parse("{\"id\":2001,\"project_id\":102,\"column_id\":1021,\"name\":\"机密并购任务\",\"start_at\":\"2026-12-02 09:00:00\",\"end_at\":\"2026-12-09 18:00:00\",\"task_user\":[{\"userid\":1,\"owner\":1}]}")

  app.set_projects_raw_hook(Some(fn(tok, _is_admin) {
    if tok == "tok-admin" { [proj101, proj102] } else { [proj101] }
  }))
  app.set_columns_raw_hook(Some(fn(_tok, pid) {
    if pid == 101 { [col101] } else { [col102] }
  }))
  app.set_tasks_raw_hook(Some(fn(_tok, pid) {
    if pid == 101 { [t1001, t1002] } else { [t2001] }
  }))

  let updated_records : Array[(Int32, String, String)] = []
  app.set_task_update_hook(Some(fn(_tok, tid, s_str, e_str) {
    updated_records.push((tid, s_str, e_str))
    (true, "")
  }))

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  let port = srv.addr.port()
  let base_url = "http://127.0.0.1:\{port}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))

    // 1. Health check
    let (h_res, h_body) = @http.get("\{base_url}/api/health")
    assert_eq(h_res.code, 200)
    let h_txt = h_body.text()
    assert_true(h_txt.to_lower().contains("wal"))

    // 2. Unauthenticated request -> 401
    let (u_res, _) = @http.get("\{base_url}/api/bootstrap")
    assert_eq(u_res.code, 401)

    // 3. Authenticated bootstrap + gantt data sync for both projects (as admin)
    let auth_hdr : Map[@http.CaseInsensitiveString, String] = Map([
      (@http.CaseInsensitiveString("Authorization"), "Bearer tok-admin"),
    ])
    let post_hdr : Map[@http.CaseInsensitiveString, String] = Map([
      (@http.CaseInsensitiveString("Authorization"), "Bearer tok-admin"),
      (@http.CaseInsensitiveString("Content-Type"), "application/json"),
    ])
    let json_hdr : Map[@http.CaseInsensitiveString, String] = Map([
      (@http.CaseInsensitiveString("Content-Type"), "application/json"),
    ])
    let (b_res, b_body) = @http.get("\{base_url}/apps/gantt/api/bootstrap", headers=auth_hdr)
    assert_eq(b_res.code, 200)
    assert_true(b_body.text().contains("公开交付项目"))
    assert_true(b_body.text().contains("内部机密项目"))

    let (g_res, g_body) = @http.get("\{base_url}/api/gantt/data?project_ids=101,102", headers=auth_hdr)
    assert_eq(g_res.code, 200)
    assert_true(g_body.text().contains("里程碑方案"))
    assert_true(g_body.text().contains("机密并购任务"))

    // 4. Batch schedule write-back -> verifies DooTask YYYY-MM-DD HH:mm times format
    let batch_payload = "{\"updates\":[{\"taskId\":1001,\"startAtMs\":\{ymd_ms(2026, 12, 2)},\"endAtMs\":\{ymd_ms(2026, 12, 6)},\"startStr\":\"2026-12-02 09:00\",\"endStr\":\"2026-12-06 18:00\"}]}"
    let (bs_res, bs_body) = @http.post(
      "\{base_url}/api/gantt/tasks/batch-schedule",
      batch_payload,
      headers=post_hdr,
    )
    assert_eq(bs_res.code, 200)
    assert_true(bs_body.text().contains("\"updatedCount\":1"))
    assert_eq(updated_records.length(), 1)
    assert_eq(updated_records[0], (1001, "2026-12-02 09:00", "2026-12-06 18:00"))

    // 5. Dependency creation + Cycle detection -> HTTP 409 CYCLE_DETECTED
    let (d1_res, _) = @http.post(
      "\{base_url}/api/dependencies",
      "{\"projectId\":101,\"predecessorTaskId\":1001,\"successorTaskId\":1002,\"depType\":\"FS\",\"lagDays\":0}",
      headers=post_hdr,
    )
    assert_eq(d1_res.code, 201)

    let (cyc_res, cyc_body) = @http.post(
      "\{base_url}/api/dependencies",
      "{\"projectId\":101,\"predecessorTaskId\":1002,\"successorTaskId\":1001,\"depType\":\"FS\",\"lagDays\":0}",
      headers=post_hdr,
    )
    assert_eq(cyc_res.code, 409)
    assert_true(cyc_body.text().contains("CYCLE_DETECTED"))

    // 6. Baseline snapshot creation
    let (bl_res, bl_body) = @http.post(
      "\{base_url}/api/baselines",
      "{\"name\":\"上线前基线\",\"projectIds\":[101]}",
      headers=post_hdr,
    )
    assert_eq(bl_res.code, 201)
    assert_true(bl_body.text().contains("上线前基线"))

    // 7. Read-only share link with password & strict project isolation (ONLY 101, NOT 102!)
    let (sh_res, sh_body) = @http.post(
      "\{base_url}/api/shares",
      "{\"title\":\"客户进度周报\",\"projectIds\":[101],\"password\":\"client2026\",\"expiresInDays\":7}",
      headers=post_hdr,
    )
    assert_eq(sh_res.code, 201)
    let sh_json = @json.parse(sh_body.text())
    let share_token = match sh_json {
      Object(m) =>
        match m.get("share") {
          Some(Object(sm)) => @gantt_server.json_str(sm, "token", "")
          _ => ""
        }
      _ => ""
    }
    assert_true(share_token.length() >= 32)

    // Without password -> 401 PASSWORD_REQUIRED
    let (p1_res, p1_body) = @http.get("\{base_url}/api/public/shares/\{share_token}")
    assert_eq(p1_res.code, 401)
    assert_true(p1_body.text().contains("PASSWORD_REQUIRED"))

    // Wrong password -> 403 INVALID_PASSWORD
    let (p2_res, p2_body) = @http.post(
      "\{base_url}/api/public/shares/\{share_token}/unlock",
      "{\"password\":\"wrongpass\"}",
      headers=json_hdr,
    )
    assert_eq(p2_res.code, 403)
    assert_true(p2_body.text().contains("INVALID_PASSWORD"))

    // Correct password -> 200 with ONLY project 101, ZERO project 102, ZERO admin email
    let (p3_res, p3_body) = @http.post(
      "\{base_url}/api/public/shares/\{share_token}/unlock",
      "{\"password\":\"client2026\"}",
      headers=json_hdr,
    )
    assert_eq(p3_res.code, 200)
    let p3_txt = p3_body.text()
    assert_true(p3_txt.contains("公开交付项目"))
    assert_true(p3_txt.contains("里程碑方案"))
    assert_false(p3_txt.contains("内部机密项目"))
    assert_false(p3_txt.contains("机密并购任务"))
    assert_false(p3_txt.contains("admin@secret.local"))

    // 8. 60s one-time download link
    let (ex_res, ex_body) = @http.post(
      "\{base_url}/api/exports",
      "{\"filename\":\"schedule.xlsx\",\"contentBase64\":\"UEsDBAoAAAAAAA==\"}",
      headers=post_hdr,
    )
    assert_eq(ex_res.code, 201)
    let ex_json = @json.parse(ex_body.text())
    let dl_token = match ex_json {
      Object(m) => @gantt_server.json_str(m, "token", "")
      _ => ""
    }
    let (dl1_res, _) = @http.get("\{base_url}/api/downloads/\{dl_token}")
    assert_eq(dl1_res.code, 200)
    let (dl2_res, _) = @http.get("\{base_url}/api/downloads/\{dl_token}")
    assert_eq(dl2_res.code, 404)

    // 9. Pre-compressed .br and .gz static serving + Vary: Accept-Encoding
    let (br_res, br_data) = @http.get(
      "\{base_url}/assets/app.js",
      headers=Map([(@http.CaseInsensitiveString("Accept-Encoding"), "br, gzip")]),
    )
    assert_eq(br_res.code, 200)
    assert_eq(br_res.headers.get("content-encoding").unwrap_or(""), "br")
    assert_true(
      br_res.headers.get("vary").unwrap_or("").to_lower().contains("accept-encoding"),
    )
    assert_eq(br_data.text(), "FAKE_BROTLI_PAYLOAD")

    let (gz_res, gz_data) = @http.get(
      "\{base_url}/assets/app.js",
      headers=Map([(@http.CaseInsensitiveString("Accept-Encoding"), "gzip")]),
    )
    assert_eq(gz_res.code, 200)
    assert_eq(gz_res.headers.get("content-encoding").unwrap_or(""), "gzip")
    assert_eq(gz_data.text(), "FAKE_GZIP_PAYLOAD")

    srv.close()
  })
}
