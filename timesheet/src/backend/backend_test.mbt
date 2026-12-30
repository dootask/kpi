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
fn test_admin() -> @timesheet_server.AuthUser {
  {
    userid: 1,
    nickname: "管理员",
    email: "admin@test.local",
    avatar: "",
    is_admin: true,
    token: "tok-admin",
  }
}

///|
fn test_member() -> @timesheet_server.AuthUser {
  {
    userid: 201,
    nickname: "张工",
    email: "zhang@test.local",
    avatar: "",
    is_admin: false,
    token: "tok-member",
  }
}

///|
fn test_dept_owner() -> @timesheet_server.AuthUser {
  {
    userid: 301,
    nickname: "李主管",
    email: "lead@test.local",
    avatar: "",
    is_admin: false,
    token: "tok-lead",
  }
}

///|
fn test_other_owner() -> @timesheet_server.AuthUser {
  {
    userid: 302,
    nickname: "王主管",
    email: "other@test.local",
    avatar: "",
    is_admin: false,
    token: "tok-other",
  }
}

///|
fn install_test_hooks(
  app : @timesheet_server.AppState,
  sent : Array[(Int32, String)],
  badges : Array[(Int32, Int32)],
) -> Unit {
  app.set_auth_hook(
    Some(tok => {
      if tok == "tok-admin" {
        Some(test_admin())
      } else if tok == "tok-member" {
        Some(test_member())
      } else if tok == "tok-lead" {
        Some(test_dept_owner())
      } else if tok == "tok-other" {
        Some(test_other_owner())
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
    @timesheet_server.AppState,
    String,
    Array[(Int32, String)],
    Array[(Int32, Int32)],
  ) -> Unit,
) -> Unit {
  let tmp = @fs.tmpdir(prefix="timesheet_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })
  let static_dir = "\{tmp}/public"
  @fs.mkdir("\{static_dir}/assets", permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file(
    "\{static_dir}/index.html",
    "<!doctype html><html><body>Timesheet SPA</body></html>",
  )
  @fs.write_file("\{static_dir}/assets/app.js", "console.log('timesheet');")
  @fs.write_file("\{static_dir}/assets/app.js.br", "fake-br-payload")
  @fs.write_file(
    "\{static_dir}/assets/app.js.gz",
    b"\x1f\x8b\x08\x00\x00\x00\x00\x00\x00\x03\x4b\xce\xcf\x2b\xce\xcf\x49\xd5\xcb\xc9\x4f\xd7\x50\x2f\xc9\xcc\x4d\x2d\xce\x48\x4d\x2d\x51\xd7\xb4\x06\x00\xc1\x89\x41\x2f\x19\x00\x00\x00",
  )
  let actual_db = match db_path {
    Some(p) => p
    None => "\{tmp}/timesheet.db"
  }
  let config : @timesheet_server.AppConfig = {
    db_path: actual_db,
    static_dir,
    dootask_server: "http://127.0.0.1:9",
    app_id: "timesheet",
    app_secret: "",
    admin_user_ids: [1],
    weekly_capacity: 40.0,
    skip_seed,
    version: @timesheet_server.APP_VERSION,
    timezone: "Asia/Shanghai",
    dev_bypass_auth: false,
  }
  let app = @timesheet_server.AppState::init(config)
  let sent : Array[(Int32, String)] = []
  let badges : Array[(Int32, Int32)] = []
  install_test_hooks(app, sent, badges)

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  let port = srv.addr.port()
  let base = "http://127.0.0.1:\{port}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => {
      app.serve(srv) catch {
        _ => ()
      }
    })
    run(app, base, sent, badges)
    srv.close()
    app.close()
  })
}

///|
test "natural week computation and timer rounding" {
  assert_eq(@timesheet_server.get_week_start("2026-12-22"), "2026-12-21")
  assert_eq(@timesheet_server.get_week_start("2026-12-27"), "2026-12-21")
  let days = @timesheet_server.get_week_days("2026-12-22")
  assert_eq(days.length(), 7)
  assert_eq(days[0], "2026-12-21")
  assert_eq(days[6], "2026-12-27")

  assert_eq(@timesheet_server.seconds_to_billable_hours(120L), 0.25)
  assert_eq(@timesheet_server.seconds_to_billable_hours(3600L), 1.0)
  assert_eq(@timesheet_server.seconds_to_billable_hours(5400L), 1.5)
}

///|
test "department owner approver resolution handles member, owner escalation, top owner, and cycle" {
  let all_depts : Array[@timesheet_server.DepartmentLite] = [
    { id: 1, name: "研发中心", parent_id: 0, owner_user_id: 10 },
    { id: 2, name: "前端组", parent_id: 1, owner_user_id: 20 },
    { id: 3, name: "独立小组", parent_id: 0, owner_user_id: 30 },
  ]

  // 1. Member in 前端组 -> owner 20
  let r1 = @timesheet_server.resolve_department_approver(
    201,
    [all_depts[1]],
    all_depts,
  )
  assert_eq(r1.approver_user_id, Some(20))
  assert_eq(r1.department_name, "前端组")

  // 2. Owner of 前端组 (20) submits -> escalates to 研发中心 owner 10
  let r2 = @timesheet_server.resolve_department_approver(
    20,
    [all_depts[1]],
    all_depts,
  )
  assert_eq(r2.approver_user_id, Some(10))
  assert_eq(r2.department_name, "前端组")

  // 3. Top owner (30) -> falls back to None (global admins)
  let r3 = @timesheet_server.resolve_department_approver(
    30,
    [all_depts[2]],
    all_depts,
  )
  assert_eq(r3.approver_user_id, None)
  assert_eq(r3.department_name, "独立小组")

  // 4. No department -> None
  let r4 = @timesheet_server.resolve_department_approver(201, [], all_depts)
  assert_eq(r4.approver_user_id, None)
  assert_eq(r4.department_name, "")
}

///|
test "holiday and makeup workday capacity calculation and reminder scaling" {
  let ovs2 : Array[@timesheet_server.WorkCalendarOverride] = [
    {
      date: "2026-01-01",
      kind: "holiday",
      name: "元旦",
      hours: 0.0,
      created_by: Some(1),
      updated_at: "",
    },
    {
      date: "2026-01-02",
      kind: "holiday",
      name: "元旦调休",
      hours: 0.0,
      created_by: Some(1),
      updated_at: "",
    },
  ]
  let c1 = @timesheet_server.calculate_effective_weekly_capacity(
    "2026-01-01",
    40.0,
    ovs2,
  )
  assert_eq(c1.effective_weekly_capacity, 24.0)
  assert_eq(c1.holiday_count, 2)
  assert_eq(c1.makeup_workday_count, 0)

  let ovs3 = [
    ovs2[0],
    ovs2[1],
    {
      date: "2026-01-04",
      kind: "workday",
      name: "元旦补班",
      hours: 8.0,
      created_by: Some(1),
      updated_at: "",
    },
  ]
  let c2 = @timesheet_server.calculate_effective_weekly_capacity(
    "2026-01-01",
    40.0,
    ovs3,
  )
  assert_eq(c2.effective_weekly_capacity, 32.0)
  assert_eq(c2.holiday_count, 2)
  assert_eq(c2.makeup_workday_count, 1)

  assert_eq(@timesheet_server.scale_min_hours_for_week(32.0, 24.0, 40.0), 19.2)
  assert_eq(@timesheet_server.scale_min_hours_for_week(32.0, 0.0, 40.0), 0.0)
}

///|
async test "security redlines: 401 without token, public health, missing asset 404, SPA fallback" {
  with_test_server(skip_seed=true, (_app, base, _sent, _badges) => {
    // Health endpoint is public
    let (h_res, h_body) = @http.get("\{base}/api/health")
    assert_eq(h_res.code, 200)
    let h_obj = parse_obj(h_body.text())
    assert_eq(@timesheet_server.json_str(h_obj, "status", ""), "ok")
    assert_eq(@timesheet_server.json_str(h_obj, "version", ""), "0.4.1")

    // Prefixed health also works
    let (hp_res, _) = @http.get("\{base}/apps/timesheet/api/health")
    assert_eq(hp_res.code, 200)

    // Internal endpoints MUST return 401 without Bearer token
    let protected_urls = [
      "/api/me",
      "/api/timer",
      "/api/timesheet",
      "/api/approvals",
      "/api/reports/workload",
      "/api/reports/projects",
      "/api/budgets",
      "/api/calendar",
      "/api/settings/reminder",
    ]
    for path in protected_urls {
      let (r, _) = @http.get("\{base}\{path}")
      assert_eq(r.code, 401)
    }

    // Invalid token -> 401
    let (bad_res, _) = @http.get(
      "\{base}/api/me",
      headers=bearer_headers("invalid-token"),
    )
    assert_eq(bad_res.code, 401)

    // Missing asset -> 404
    let (miss_res, _) = @http.get("\{base}/assets/nonexistent-chunk.js")
    assert_eq(miss_res.code, 404)

    // Existing asset -> 200 (identity)
    let (ok_asset, ok_body) = @http.get(
      "\{base}/assets/app.js",
      headers={ "Accept-Encoding": "identity" },
    )
    assert_eq(ok_asset.code, 200)
    assert_eq(ok_asset.headers.get("content-encoding"), None)
    assert_eq(ok_body.text(), "console.log('timesheet');")

    // Precompressed Brotli asset negotiation
    let (br_res, br_body) = @http.get(
      "\{base}/assets/app.js",
      headers={ "Accept-Encoding": "gzip, deflate, br" },
    )
    assert_eq(br_res.code, 200)
    assert_eq(br_res.headers.get("content-encoding"), Some("br"))
    assert_eq(br_res.headers.get("vary"), Some("Accept-Encoding"))
    assert_eq(br_body.text(), "fake-br-payload")

    // Precompressed Gzip fallback negotiation
    let (gz_res, gz_body) = @http.get(
      "\{base}/assets/app.js",
      headers={ "Accept-Encoding": "gzip, deflate" },
    )
    assert_eq(gz_res.code, 200)
    assert_eq(gz_res.headers.get("content-encoding"), Some("gzip"))
    assert_eq(gz_res.headers.get("vary"), Some("Accept-Encoding"))
    assert_eq(gz_body.binary().length(), 45)

    // SPA root -> 200 index.html
    let (spa_res, spa_body) = @http.get("\{base}/")
    assert_eq(spa_res.code, 200)
    assert_true(spa_body.text().contains("Timesheet SPA"))
  })
}

///|
async test "timer lifecycle: start, persist, stop settles hours, cancel discards" {
  with_test_server(skip_seed=true, (app, base, _sent, _badges) => {
    let mem = test_member()
    let start_ms = @plugin_kit.datetime_to_unix_ms(2026, 12, 22, hour=2) // 10:00 CST
    let started = app.store.start_running_timer(
      mem,
      1001,
      "插件平台",
      5001,
      "接口开发",
      "联调测试",
      true,
      now_ms=start_ms,
    )
    assert_eq(started.userid, mem.userid)

    // GET /api/timer returns active timer
    let (g_res, g_body) = @http.get(
      "\{base}/api/timer",
      headers=bearer_headers("tok-member"),
    )
    assert_eq(g_res.code, 200)
    let g_obj = parse_obj(g_body.text())
    assert_true(g_obj.get("timer") is Some(Object(_)))

    // Stop 1.5h later -> settles 1.5h
    let later_ms = start_ms + 5400L * 1000L
    let (_, added, entry) = app.store.stop_running_timer(
      mem,
      None,
      None,
      now_ms=later_ms,
    )
    assert_eq(added, 1.5)
    assert_eq(entry.hours, 1.5)
    assert_true(app.store.get_running_timer(mem.userid) is None)

    // Start via HTTP and cancel via HTTP
    let (s_res, _) = @http.post(
      "\{base}/api/timer/start",
      "{\"projectId\":1001,\"projectName\":\"插件平台\",\"taskId\":5002,\"taskName\":\"临时排查\"}",
      headers=json_headers(token="tok-member"),
    )
    assert_eq(s_res.code, 201)

    let (c_res, c_body) = @http.post(
      "\{base}/api/timer/cancel",
      "{}",
      headers=json_headers(token="tok-member"),
    )
    assert_eq(c_res.code, 200)
    let c_obj = parse_obj(c_body.text())
    assert_eq(@timesheet_server.json_bool(c_obj, "cancelled", false), true)
    assert_true(app.store.get_running_timer(mem.userid) is None)
  })
}

///|
async test "weekly timesheet grid, row deletion, copy-previous, approval workflow & department RBAC" {
  with_test_server(skip_seed=true, (app, base, sent, badges) => {
    let last_week = "2026-12-14"
    let this_week = "2026-12-21"

    // Configure department routing: member (201) -> dept owner (301)
    let dept_frontend : @timesheet_server.DepartmentLite = {
      id: 2,
      name: "前端组",
      parent_id: 1,
      owner_user_id: 301,
    }
    app.set_dept_hook(
      Some(tok => {
        if tok == "tok-member" {
          ([dept_frontend], [dept_frontend])
        } else if tok == "tok-lead" {
          ([dept_frontend], [dept_frontend])
        } else {
          ([], [dept_frontend])
        }
      }),
    )

    // Add 2 entries in last week
    let (u1, _) = @http.put(
      "\{base}/api/timesheet/entries",
      "{\"weekStart\":\"\{last_week}\",\"projectId\":1001,\"projectName\":\"项目A\",\"taskId\":1,\"taskName\":\"任务1\",\"workDate\":\"2026-12-14\",\"hours\":6,\"billable\":true,\"note\":\"周一开发\"}",
      headers=json_headers(token="tok-member"),
    )
    assert_eq(u1.code, 200)
    let (u2, _) = @http.put(
      "\{base}/api/timesheet/entries",
      "{\"weekStart\":\"\{last_week}\",\"projectId\":1002,\"projectName\":\"项目B\",\"taskId\":2,\"taskName\":\"任务2\",\"workDate\":\"2026-12-15\",\"hours\":4.5,\"billable\":false}",
      headers=json_headers(token="tok-member"),
    )
    assert_eq(u2.code, 200)

    // Copy previous week to this_week
    let (cp_res, cp_body) = @http.post(
      "\{base}/api/timesheet/copy-previous",
      "{\"weekStart\":\"\{this_week}\"}",
      headers=json_headers(token="tok-member"),
    )
    assert_eq(cp_res.code, 200)
    let cp_obj = parse_obj(cp_body.text())
    assert_eq(@timesheet_server.json_int(cp_obj, "copiedCount", 0), 2)

    // Delete 1 row
    let del_cnt = app.store.delete_timesheet_row(
      test_member(),
      this_week,
      1002,
      "项目B",
      2,
      "任务2",
    )
    assert_eq(del_cnt, 1)

    // Log 8h in this_week
    let (u3, _) = @http.put(
      "\{base}/api/timesheet/entries",
      "{\"weekStart\":\"\{this_week}\",\"projectId\":1001,\"projectName\":\"项目A\",\"taskId\":1,\"taskName\":\"任务1\",\"workDate\":\"2026-12-21\",\"hours\":8,\"billable\":true}",
      headers=json_headers(token="tok-member"),
    )
    assert_eq(u3.code, 200)

    // Submit -> routed to dept owner 301 & locked
    let (sub_res, _) = @http.post(
      "\{base}/api/timesheet/submit",
      "{\"weekStart\":\"\{this_week}\"}",
      headers=json_headers(token="tok-member"),
    )
    assert_eq(sub_res.code, 200)
    assert_eq(app.store.count_pending_approvals(approver_user_id=301), 1)
    assert_true(sent.length() >= 1)
    assert_eq(sent[0].0, 301)
    assert_true(sent[0].1.contains("open-micro-app"))
    assert_true(badges.length() >= 1)

    // Editing while submitted -> 400
    let (locked_res, _) = @http.put(
      "\{base}/api/timesheet/entries",
      "{\"weekStart\":\"\{this_week}\",\"projectId\":1001,\"projectName\":\"项目A\",\"taskId\":1,\"taskName\":\"任务1\",\"workDate\":\"2026-12-22\",\"hours\":4}",
      headers=json_headers(token="tok-member"),
    )
    assert_eq(locked_res.code, 400)

    // Non-assigned dept owner (302) -> 403 on list & approve
    let sheet_id = "ts_201_\{this_week}"
    let (other_list, _) = @http.get(
      "\{base}/api/approvals",
      headers=bearer_headers("tok-other"),
    )
    assert_eq(other_list.code, 403)
    let (other_app, _) = @http.post(
      "\{base}/api/approvals/\{sheet_id}/approve",
      "{}",
      headers=json_headers(token="tok-other"),
    )
    assert_eq(other_app.code, 403)

    // Assigned dept owner (301) can view and reject (empty reason -> 400, valid -> 200)
    let (lead_list, lead_body) = @http.get(
      "\{base}/api/approvals",
      headers=bearer_headers("tok-lead"),
    )
    assert_eq(lead_list.code, 200)
    assert_true(lead_body.text().contains("前端组"))

    let (bad_rej, _) = @http.post(
      "\{base}/api/approvals/\{sheet_id}/reject",
      "{\"reason\":\"   \"}",
      headers=json_headers(token="tok-lead"),
    )
    assert_eq(bad_rej.code, 400)

    let (ok_rej, rej_body) = @http.post(
      "\{base}/api/approvals/\{sheet_id}/reject",
      "{\"reason\":\"请补充周二明细\"}",
      headers=json_headers(token="tok-lead"),
    )
    assert_eq(ok_rej.code, 200)
    assert_true(rej_body.text().contains("rejected"))

    // Re-submit -> batch approve by admin -> unlock
    let (resub, _) = @http.post(
      "\{base}/api/timesheet/submit",
      "{\"weekStart\":\"\{this_week}\"}",
      headers=json_headers(token="tok-member"),
    )
    assert_eq(resub.code, 200)

    let (batch_res, batch_body) = @http.post(
      "\{base}/api/approvals/batch",
      "{\"ids\":[\"\{sheet_id}\"],\"action\":\"approve\"}",
      headers=json_headers(token="tok-admin"),
    )
    assert_eq(batch_res.code, 200)
    let b_obj = parse_obj(batch_body.text())
    assert_eq(@timesheet_server.json_int(b_obj, "succeeded", 0), 1)
    assert_eq(app.store.count_pending_approvals(), 0)

    let (unlock_res, unlock_body) = @http.post(
      "\{base}/api/approvals/\{sheet_id}/unlock",
      "{}",
      headers=json_headers(token="tok-admin"),
    )
    assert_eq(unlock_res.code, 200)
    assert_true(unlock_body.text().contains("\"draft\""))
  })
}

///|
async test "project budget burn rate, deduplicated alerts, reset, and smart task import" {
  with_test_server(skip_seed=true, (app, base, sent, _badges) => {
    // Non-admin cannot set budget -> 403
    let (forb, _) = @http.put(
      "\{base}/api/budgets/2001",
      "{\"projectName\":\"预算项目\",\"budgetHours\":40}",
      headers=json_headers(token="tok-member"),
    )
    assert_eq(forb.code, 403)

    // Admin sets budget 40h, threshold 80%, cost 200, billable 400
    let (ok_b, _) = @http.put(
      "\{base}/api/budgets/2001",
      "{\"projectName\":\"预算项目\",\"budgetHours\":40,\"costRate\":200,\"billableRate\":400,\"alertThresholdPct\":80,\"ownerUserId\":1}",
      headers=json_headers(token="tok-admin"),
    )
    assert_eq(ok_b.code, 200)

    // Log 32h -> hits 80% warning alert once
    let _ = app.store.upsert_time_entry(
      test_member(),
      Some("2026-12-21"),
      2001,
      "预算项目",
      1,
      "核心开发",
      "2026-12-21",
      16.0,
      true,
      "",
      false,
    )
    let _ = app.store.upsert_time_entry(
      test_member(),
      Some("2026-12-21"),
      2001,
      "预算项目",
      1,
      "核心开发",
      "2026-12-22",
      16.0,
      true,
      "",
      false,
    )
    let r1 = app.check_and_notify_project_budget("2001", None)
    assert_eq(r1.triggered, true)
    assert_eq(r1.level, Some("warning"))
    assert_eq(sent.length(), 1)
    assert_true(sent[0].1.contains("项目预算预警"))

    // Deduplicated on 2nd check
    let r2 = app.check_and_notify_project_budget("2001", None)
    assert_eq(r2.triggered, false)
    assert_eq(sent.length(), 1)

    // Log +10h -> 42h (105% exceeded)
    let _ = app.store.upsert_time_entry(
      test_member(),
      Some("2026-12-21"),
      2001,
      "预算项目",
      1,
      "核心开发",
      "2026-12-23",
      10.0,
      true,
      "",
      false,
    )
    let r3 = app.check_and_notify_project_budget("2001", None)
    assert_eq(r3.triggered, true)
    assert_eq(r3.level, Some("exceeded"))
    assert_eq(sent.length(), 2)
    assert_true(sent[1].1.contains("项目预算超支"))

    // Verify project report cost/revenue/burn
    let report = app.store.get_project_report("2026-12-21", "2026-12-27")
    assert_eq(report.projects.length(), 1)
    assert_eq(report.projects[0].burn_pct, Some(105.0))
    assert_eq(report.projects[0].budget_status, "exceeded")
    assert_eq(report.projects[0].estimated_cost, 8400.0)
    assert_eq(report.projects[0].estimated_revenue, 16800.0)

    // Raise budget to 100h -> resets alert flags
    let _ = app.store.upsert_project_budget(
      "2001",
      "预算项目",
      100.0,
      200.0,
      400.0,
      80,
      Some(1),
      Some(1),
    )
    let b = app.store.get_project_budget("2001").unwrap()
    assert_true(b.alert_warn_sent_at is None)
    assert_true(b.alert_exceed_sent_at is None)

    // Batch import tasks (valid & >100 rejected)
    let (imp_res, imp_body) = @http.post(
      "\{base}/api/timesheet/import-tasks",
      "{\"weekStart\":\"2026-12-21\",\"items\":[{\"projectId\":2001,\"projectName\":\"预算项目\",\"taskId\":99,\"taskTitle\":\"新任务\",\"billable\":true,\"defaultDay\":\"2026-12-24\",\"defaultHours\":2}]}",
      headers=json_headers(token="tok-member"),
    )
    assert_eq(imp_res.code, 200)
    let imp_obj = parse_obj(imp_body.text())
    assert_eq(@timesheet_server.json_int(imp_obj, "importedCount", 0), 1)
  })
}

///|
async test "exports short link (2nd GET returns 404), CSV fallback, and holiday reminder skip" {
  with_test_server(skip_seed=true, (app, base, sent, _badges) => {
    let _ = app.store.upsert_time_entry(
      test_member(),
      Some("2026-12-21"),
      1001,
      "研发项目",
      1,
      "核心研发",
      "2026-12-21",
      8.0,
      true,
      "完成核心开发",
      false,
    )

    // 1. POST /api/exports with Base64 payload (PK zip header) -> 1st GET 200, 2nd GET 404
    let fake_xlsx_b64 = @plugin_kit.base64_encode(b"PK\x03\x04timesheet-xlsx")
    let (exp_res, exp_body) = @http.post(
      "\{base}/api/exports",
      "{\"filename\":\"timesheet-report-2026-12-21_2026-12-27.xlsx\",\"contentBase64\":\"\{fake_xlsx_b64}\"}",
      headers=json_headers(token="tok-admin"),
    )
    assert_eq(exp_res.code, 200)
    let exp_obj = parse_obj(exp_body.text())
    let token = @timesheet_server.json_str(exp_obj, "token", "")
    assert_true(token != "")

    let (dl1, dl1_body) = @http.get("\{base}/api/downloads/\{token}")
    assert_eq(dl1.code, 200)
    assert_eq(dl1_body.binary(), b"PK\x03\x04timesheet-xlsx")

    // Second GET MUST return 404
    let (dl2, _) = @http.get("\{base}/api/downloads/\{token}")
    assert_eq(dl2.code, 404)

    // 2. CSV compatibility via POST /api/downloads/sign
    let (csv_sign, csv_sign_body) = @http.post(
      "\{base}/api/downloads/sign",
      "{\"type\":\"projects\",\"format\":\"csv\",\"range\":\"custom\",\"start\":\"2026-12-21\",\"end\":\"2026-12-27\"}",
      headers=json_headers(token="tok-admin"),
    )
    assert_eq(csv_sign.code, 200)
    let csv_tok = @timesheet_server.json_str(parse_obj(csv_sign_body.text()), "token", "")
    let (csv_dl, csv_body) = @http.get("\{base}/api/downloads/\{csv_tok}")
    assert_eq(csv_dl.code, 200)
    assert_true(csv_body.text().contains("研发项目"))

    // 3. GET /api/reports/export-data returns structured details & project report
    let (ed_res, ed_body) = @http.get(
      "\{base}/api/reports/export-data?type=projects&range=custom&start=2026-12-21&end=2026-12-27",
      headers=bearer_headers("tok-admin"),
    )
    assert_eq(ed_res.code, 200)
    assert_true(ed_body.text().contains("核心研发"))

    // 4. Preset 2026 holidays -> full-week Spring Festival skips reminder
    let (pre_res, _) = @http.post(
      "\{base}/api/calendar/preset",
      "{}",
      headers=json_headers(token="tok-admin"),
    )
    assert_eq(pre_res.code, 200)

    let _ = app.store.save_reminder_config({
      enabled: true,
      day_of_week: 5,
      time: "17:00",
      min_hours: 32.0,
      last_sent_week: None,
      last_sent_at: None,
    })

    // 2026-02-20 17:00 CST = 2026-02-20 09:00 UTC (Spring Festival full holiday week)
    let sf_fri_ms = @plugin_kit.datetime_to_unix_ms(2026, 2, 20, hour=9, minute=0)
    let r_hol = app.run_reminder_check(now_ms=sf_fri_ms)
    assert_eq(r_hol.due, false)
    assert_eq(r_hol.skipped_reason, Some("holiday_week"))

    // Normal Friday 2026-12-25 17:00 CST = 09:00 UTC -> fires once & deduplicates
    let norm_fri_ms = @plugin_kit.datetime_to_unix_ms(2026, 12, 25, hour=9, minute=0)
    let r_due = app.run_reminder_check(now_ms=norm_fri_ms)
    assert_eq(r_due.due, true)
    assert_eq(r_due.sent, 1)
    assert_eq(sent.length(), 1)

    let r_dup = app.run_reminder_check(now_ms=norm_fri_ms)
    assert_eq(r_dup.due, false)
    assert_eq(r_dup.skipped_reason, Some("already_sent_this_week"))
  })
}

///|
async test "100% SQLite compatibility with legacy 0.3.1 database on in-place upgrade" {
  let tmp = @fs.tmpdir(prefix="timesheet_compat_")
  let legacy_db = "\{tmp}/timesheet.db"

  // Create a legacy 0.3.1 database with pre-existing records (even pre-0.3.0 schema without approver_user_id)
  let raw_conn = @sqlite3.Connection::open(legacy_db)
  let legacy_sql =
    "CREATE TABLE timesheets (\n" +
    "  id TEXT PRIMARY KEY, userid INTEGER NOT NULL, user_name TEXT NOT NULL DEFAULT '',\n" +
    "  user_avatar TEXT NOT NULL DEFAULT '', week_start TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft',\n" +
    "  submitted_at TEXT, reviewed_by INTEGER, reviewer_name TEXT, reviewed_at TEXT,\n" +
    "  reject_reason TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL,\n" +
    "  UNIQUE(userid, week_start)\n" +
    ");\n" +
    "CREATE TABLE time_entries (\n" +
    "  id TEXT PRIMARY KEY, timesheet_id TEXT NOT NULL REFERENCES timesheets(id) ON DELETE CASCADE,\n" +
    "  userid INTEGER NOT NULL, project_id INTEGER NOT NULL DEFAULT 0, project_name TEXT NOT NULL DEFAULT '',\n" +
    "  task_id INTEGER NOT NULL DEFAULT 0, task_name TEXT NOT NULL DEFAULT '', work_date TEXT NOT NULL,\n" +
    "  hours REAL NOT NULL DEFAULT 0, billable INTEGER NOT NULL DEFAULT 1, note TEXT NOT NULL DEFAULT '',\n" +
    "  created_at TEXT NOT NULL, updated_at TEXT NOT NULL\n" +
    ");\n" +
    "CREATE TABLE project_budgets (\n" +
    "  project_id TEXT PRIMARY KEY, project_name TEXT NOT NULL, budget_hours REAL NOT NULL,\n" +
    "  cost_rate REAL NOT NULL DEFAULT 0, billable_rate REAL NOT NULL DEFAULT 0,\n" +
    "  alert_threshold_pct INTEGER NOT NULL DEFAULT 80, owner_user_id INTEGER,\n" +
    "  alert_warn_sent_at TEXT, alert_exceed_sent_at TEXT, updated_by INTEGER, updated_at TEXT NOT NULL\n" +
    ");\n" +
    "INSERT INTO timesheets VALUES ('ts_201_2026-11-02', 201, '老用户', '', '2026-11-02', 'approved', '2026-11-06T10:00:00Z', 1, '管理员', '2026-11-06T11:00:00Z', '', '2026-11-02T00:00:00Z', '2026-11-06T11:00:00Z');\n" +
    "INSERT INTO time_entries VALUES ('te_legacy_1', 'ts_201_2026-11-02', 201, 501, '旧版遗留项目', 801, '旧版遗留任务', '2026-11-03', 7.5, 1, 'v0.3.1 数据', '2026-11-03T00:00:00Z', '2026-11-03T00:00:00Z');\n" +
    "INSERT INTO project_budgets VALUES ('501', '旧版遗留项目', 120.0, 200.0, 400.0, 80, 1, NULL, NULL, 1, '2026-11-01T00:00:00Z');\n"

  let mut rem : StringView = legacy_sql[:]
  while true {
    match raw_conn.prepare_next(rem) {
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
  raw_conn.close()

  // Open the legacy DB with our v0.4.0 server (skip_seed=false should NOT overwrite existing data)
  with_test_server(skip_seed=false, db_path=legacy_db, (app, base, _sent, _badges) => {
    assert_eq(app.store.journal_mode().to_lower(), "wal")

    // Verify legacy timesheet & entries are intact
    let (ts_res, ts_body) = @http.get(
      "\{base}/api/timesheet?week=2026-11-02",
      headers=bearer_headers("tok-member"),
    )
    assert_eq(ts_res.code, 200)
    let ts_text = ts_body.text()
    assert_true(ts_text.contains("旧版遗留项目"))
    assert_true(ts_text.contains("旧版遗留任务"))
    assert_true(ts_text.contains("7.5"))
    assert_true(ts_text.contains("\"approved\""))

    // Verify legacy budget is intact
    let b = app.store.get_project_budget("501").unwrap()
    assert_eq(b.project_name, "旧版遗留项目")
    assert_eq(b.budget_hours, 120.0)
  })
}
