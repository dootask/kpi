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
fn test_admin() -> @onboarding_server.AuthUser {
  {
    userid: 1,
    nickname: "苏晴HR",
    email: "hr@dootask.local",
    avatar: "",
    is_admin: true,
    token: "dta_admin",
  }
}

///|
fn test_manager() -> @onboarding_server.AuthUser {
  {
    userid: 10,
    nickname: "陈志远主管",
    email: "mgr@dootask.local",
    avatar: "",
    is_admin: false,
    token: "dta_manager",
  }
}

///|
fn test_mentor() -> @onboarding_server.AuthUser {
  {
    userid: 20,
    nickname: "陆明导师",
    email: "mentor@dootask.local",
    avatar: "",
    is_admin: false,
    token: "dta_mentor",
  }
}

///|
fn test_it() -> @onboarding_server.AuthUser {
  {
    userid: 30,
    nickname: "王磊IT",
    email: "it@dootask.local",
    avatar: "",
    is_admin: false,
    token: "dta_it",
  }
}

///|
fn test_employee() -> @onboarding_server.AuthUser {
  {
    userid: 40,
    nickname: "李星河新人",
    email: "emp@dootask.local",
    avatar: "",
    is_admin: false,
    token: "dta_employee",
  }
}

///|
fn test_stranger() -> @onboarding_server.AuthUser {
  {
    userid: 99,
    nickname: "无关员工",
    email: "stranger@dootask.local",
    avatar: "",
    is_admin: false,
    token: "dta_stranger",
  }
}

///|
async fn with_test_server(
  skip_seed~ : Bool = false,
  run : async (
    @onboarding_server.AppState,
    String,
    Array[(Int32, String)],
    Array[(Int32, Int32)],
    Array[(Int32, String, String, Array[Int32])],
  ) -> Unit,
) -> Unit {
  let tmp = @fs.tmpdir(prefix="onboarding_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })

  let sdir = "\{tmp}/public"
  let udir = "\{tmp}/uploads"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir("\{sdir}/assets", permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(udir, permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file(
    "\{sdir}/index.html",
    "<!doctype html><html><body>Onboarding SPA</body></html>",
  )
  @fs.write_file("\{sdir}/assets/app.js", "console.log('onboarding');")
  @fs.write_file("\{sdir}/assets/app.js.br", "BROTLI_PRECOMPRESSED_PAYLOAD")
  @fs.write_file("\{sdir}/assets/app.js.gz", "GZIP_PRECOMPRESSED_PAYLOAD")

  let config : @onboarding_server.AppConfig = {
    db_path: "\{tmp}/onboarding.db",
    uploads_dir: udir,
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "onboarding",
    app_secret: "",
    admin_user_ids: [1],
    default_it_user_ids: [30],
    skip_seed,
    version: "0.1.0",
    dev_bypass_auth: false,
  }
  let app = @onboarding_server.AppState::init(config)
  defer app.close()

  let sent : Array[(Int32, String)] = []
  let badges : Array[(Int32, Int32)] = []
  let dispatched_tasks : Array[(Int32, String, String, Array[Int32])] = []

  app.set_auth_hook(
    Some(tok => {
      match tok {
        "dta_admin" => Some(test_admin())
        "dta_manager" => Some(test_manager())
        "dta_mentor" => Some(test_mentor())
        "dta_it" => Some(test_it())
        "dta_employee" => Some(test_employee())
        "dta_stranger" => Some(test_stranger())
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
    Some((uid, cnt) => {
      badges.push((uid, cnt))
    }),
  )
  app.set_departments_hook(
    Some(_ => [
      { id: 10, name: "研发部", parent_id: 0, level: 0 },
      { id: 20, name: "产品部", parent_id: 0, level: 0 },
    ]),
  )
  app.set_projects_hook(
    Some(_ => [{ id: 501, name: "人力行政协作项目", desc: "入离职任务追踪" }]),
  )
  app.set_pending_tasks_hook(Some((uid, _) => if uid == 40 { 7 } else { 0 }))
  app.set_create_task_hook(
    Some((pid, name, content, owners) => {
      dispatched_tasks.push((pid, name, content, owners))
      { id: 8801, name, project_id: pid, raw: Json::null() }
    }),
  )

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  defer srv.close()
  let base_url = "http://127.0.0.1:\{srv.addr.port()}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))
    run(app, base_url, sent, badges, dispatched_tasks)
  })
}

///|
test "date arithmetic and safe HTML paragraph conversion" {
  // Exact offset calculation across month & leap-year boundaries (ms timestamps to format_date_utc)
  assert_eq(@onboarding_server.add_days_iso("2026-03-01", -3), "2026-02-26")
  assert_eq(@onboarding_server.add_days_iso("2024-03-01", -1), "2024-02-29")
  assert_eq(@onboarding_server.add_days_iso("2026-01-15", 0), "2026-01-15")
  assert_eq(@onboarding_server.add_days_iso("2026-01-15", 30), "2026-02-14")
  assert_eq(@onboarding_server.add_days_iso("2026-01-15", 90), "2026-04-15")
  assert_eq(@onboarding_server.add_days_iso("2026-12-30", 5), "2027-01-04")
  assert_eq(
    @onboarding_server.diff_days_iso("2026-06-01", "2026-06-15"),
    Some(14),
  )
  assert_eq(
    @onboarding_server.diff_days_iso("2026-06-15", "2026-06-10"),
    Some(-5),
  )

  // HTML escaping & <p> paragraph conversion for DooTask addTask
  let html = @onboarding_server.plain_text_to_task_html(
    "第一行 <script>alert(1)</script>\n\n第二行 A & B",
  )
  assert_eq(
    html,
    "<p>第一行 &lt;script&gt;alert(1)&lt;/script&gt;</p><p><br></p><p>第二行 A &amp; B</p>",
  )
}

///|
async test "seed data, health check, 401 auth guard, and static .br/.gz serving" {
  with_test_server(async fn(_app, base, _sent, _badges, _tasks) {
    // 1. Public health check
    let (h_res, h_body) = @http.get("\{base}/api/health")
    assert_eq(h_res.code, 200)
    let h_obj = parse_obj(h_body.text())
    assert_eq(h_obj.get("ok"), Some(Json::boolean(true)))
    assert_eq(h_obj.get("service"), Some(Json::string("onboarding")))

    // 2. Unauthenticated API call returns 401
    let (u_res, _) = @http.get("\{base}/api/processes")
    assert_eq(u_res.code, 401)

    // 3. Seed data: 3 templates & 3 processes
    let (t_res, t_body) = @http.get(
      "\{base}/api/templates",
      headers=bearer_headers("dta_admin"),
    )
    assert_eq(t_res.code, 200)
    let t_obj = parse_obj(t_body.text())
    assert_eq(t_obj.get("total"), Some(Json::number(3.0)))

    let (p_res, p_body) = @http.get(
      "\{base}/api/processes",
      headers=bearer_headers("dta_admin"),
    )
    assert_eq(p_res.code, 200)
    let p_obj = parse_obj(p_body.text())
    assert_eq(p_obj.get("total"), Some(Json::number(3.0)))

    // 4. Static .br negotiation & Vary: Accept-Encoding
    let br_h : Map[@http.CaseInsensitiveString, String] = Map([])
    br_h[@http.CaseInsensitiveString("Accept-Encoding")] = "gzip, deflate, br"
    let (br_res, br_body) = @http.get(
      "\{base}/apps/onboarding/assets/app.js",
      headers=br_h,
    )
    assert_eq(br_res.code, 200)
    assert_eq(
      br_res.headers.get(@http.CaseInsensitiveString("content-encoding")),
      Some("br"),
    )
    assert_eq(
      br_res.headers.get(@http.CaseInsensitiveString("vary")),
      Some("Accept-Encoding"),
    )
    assert_eq(br_body.text(), "BROTLI_PRECOMPRESSED_PAYLOAD")

    // 5. Static .gz negotiation
    let gz_h : Map[@http.CaseInsensitiveString, String] = Map([])
    gz_h[@http.CaseInsensitiveString("Accept-Encoding")] = "gzip"
    let (gz_res, gz_body) = @http.get(
      "\{base}/apps/onboarding/assets/app.js",
      headers=gz_h,
    )
    assert_eq(gz_res.code, 200)
    assert_eq(
      gz_res.headers.get(@http.CaseInsensitiveString("content-encoding")),
      Some("gzip"),
    )
    assert_eq(gz_body.text(), "GZIP_PRECOMPRESSED_PAYLOAD")

    // 6. Missing asset -> 404; SPA route -> 200 index.html
    let (miss_res, _) = @http.get("\{base}/apps/onboarding/assets/missing.js")
    assert_eq(miss_res.code, 404)
    let (spa_res, spa_body) = @http.get("\{base}/apps/onboarding/probation")
    assert_eq(spa_res.code, 200)
    assert_true(spa_body.text().contains("Onboarding SPA"))
  })
}

///|
async test "template instantiation calculates exact offset due dates & dispatches DooTask task" {
  with_test_server(skip_seed=false, async fn(
    _app,
    base,
    sent,
    _badges,
    dispatched_tasks,
  ) {
    // Instantiate onboarding from tpl_rd_onboarding with startDate = 2026-05-10
    let payload =
      #|{
      #|  "processType": "onboarding",
      #|  "employeeUserId": 40,
      #|  "employeeName": "李星河新人",
      #|  "jobTitle": "后端研发工程师",
      #|  "departmentName": "研发部",
      #|  "templateId": "tpl_rd_onboarding",
      #|  "startDate": "2026-05-10",
      #|  "managerId": 10,
      #|  "managerName": "陈志远主管",
      #|  "mentorId": 20,
      #|  "mentorName": "陆明导师",
      #|  "itId": 30,
      #|  "itName": "王磊IT",
      #|  "notifyGroupId": 777,
      #|  "notifyGroupName": "研发入职欢迎群",
      #|  "dootaskProjectId": 501
      #|}
    let (res, body) = @http.post(
      "\{base}/api/processes",
      payload,
      headers=json_headers(token="dta_admin"),
    )
    assert_eq(res.code, 201)
    let obj = parse_obj(body.text())
    let proc = match obj.get("process") {
      Some(Object(m)) => m
      _ => abort("missing process")
    }
    assert_eq(proc.get("startDate"), Some(Json::string("2026-05-10")))
    // Default probation_end_date = 2026-05-10 + 90 days = 2026-08-08
    assert_eq(proc.get("probationEndDate"), Some(Json::string("2026-08-08")))

    let items = match obj.get("items") {
      Some(Array(a)) => a
      _ => abort("missing items")
    }
    assert_eq(items.length(), 9)

    // Verify exact offset due dates: item 0 (-3d -> 2026-05-07), item 2 (0d -> 2026-05-10), item 6 (+30d -> 2026-06-09), item 8 (+85d -> 2026-08-03)
    let item0 = match items[0] {
      Object(m) => m
      _ => abort("item0")
    }
    assert_eq(item0.get("dueDate"), Some(Json::string("2026-05-07")))
    assert_eq(item0.get("ownerRole"), Some(Json::string("it")))
    assert_eq(item0.get("assigneeId"), Some(Json::number(30.0)))

    let item2 = match items[2] {
      Object(m) => m
      _ => abort("item2")
    }
    assert_eq(item2.get("dueDate"), Some(Json::string("2026-05-10")))

    let item6 = match items[6] {
      Object(m) => m
      _ => abort("item6")
    }
    assert_eq(item6.get("dueDate"), Some(Json::string("2026-06-09")))

    let item8 = match items[8] {
      Object(m) => m
      _ => abort("item8")
    }
    assert_eq(item8.get("dueDate"), Some(Json::string("2026-08-03")))
    assert_eq(item8.get("assigneeId"), Some(Json::number(40.0)))

    // Notifications sent to participants and notifyGroup (-777)
    assert_true(sent.length() >= 4)

    // New hire opens /api/my-onboarding -> sees their personal onboarding pass!
    let (my_res, my_body) = @http.get(
      "\{base}/api/my-onboarding",
      headers=bearer_headers("dta_employee"),
    )
    assert_eq(my_res.code, 200)
    let my_obj = parse_obj(my_body.text())
    assert_eq(my_obj.get("found"), Some(Json::boolean(true)))

    // One-click dispatch item0 to real DooTask project task with HTML <p> paragraphs
    let item0_id = @onboarding_server.json_str(item0, "id", "")
    let (dt_res, dt_body) = @http.post(
      "\{base}/api/items/\{item0_id}/dispatch-task",
      "{\"projectId\": 501}",
      headers=json_headers(token="dta_admin"),
    )
    assert_eq(dt_res.code, 201)
    assert_eq(dispatched_tasks.length(), 1)
    let (pid, tname, thtml, towners) = dispatched_tasks[0]
    assert_eq(pid, 501)
    assert_true(tname.contains("李星河新人"))
    assert_true(thtml.contains("<p>"))
    assert_eq(towners, [30])
    let dt_obj = parse_obj(dt_body.text())
    let updated_item = match dt_obj.get("item") {
      Some(Object(m)) => m
      _ => abort("missing item")
    }
    assert_eq(updated_item.get("dootaskTaskId"), Some(Json::number(8801.0)))
  })
}

///|
async test "offboarding mandatory gate returns HTTP 409 until all mandatory items are signed off" {
  with_test_server(skip_seed=false, async fn(_app, base, _sent, _badges, _tasks) {
    // Initiate offboarding for employee 40 (mock pending DooTask tasks = 7)
    let payload =
      #|{
      #|  "processType": "offboarding",
      #|  "employeeUserId": 40,
      #|  "employeeName": "李星河新人",
      #|  "jobTitle": "运维工程师",
      #|  "departmentName": "基础架构部",
      #|  "templateId": "tpl_standard_offboarding",
      #|  "startDate": "2026-06-20",
      #|  "managerId": 10,
      #|  "managerName": "陈志远主管",
      #|  "itId": 30,
      #|  "itName": "王磊IT",
      #|  "leaveReason": "个人发展"
      #|}
    let (c_res, c_body) = @http.post(
      "\{base}/api/processes",
      payload,
      headers=json_headers(token="dta_admin"),
    )
    assert_eq(c_res.code, 201)
    let c_obj = parse_obj(c_body.text())
    let proc = match c_obj.get("process") {
      Some(Object(m)) => m
      _ => abort("missing process")
    }
    let proc_id = @onboarding_server.json_str(proc, "id", "")
    // Auto-fetched DooTask pending tasks count = 7!
    assert_eq(proc.get("dootaskPendingTasks"), Some(Json::number(7.0)))

    // Attempt to complete immediately -> MUST return HTTP 409 MANDATORY_ITEMS_PENDING!
    let (block_res, block_body) = @http.post(
      "\{base}/api/processes/\{proc_id}/complete",
      "{}",
      headers=json_headers(token="dta_admin"),
    )
    assert_eq(block_res.code, 409)
    let block_obj = parse_obj(block_body.text())
    assert_eq(
      block_obj.get("code"),
      Some(Json::string("MANDATORY_ITEMS_PENDING")),
    )
    assert_eq(block_obj.get("pendingCount"), Some(Json::number(7.0)))

    // Permission isolation: departing employee CANNOT sign off IT's mandatory account revocation item -> 403!
    let items = match c_obj.get("items") {
      Some(Array(a)) => a
      _ => abort("missing items")
    }
    let mut it_item_id = ""
    for el in items {
      if el is Object(m) &&
        @onboarding_server.json_str(m, "ownerRole", "") == "it" {
        it_item_id = @onboarding_server.json_str(m, "id", "")
        break
      }
    }
    assert_true(it_item_id != "")
    let (forbid_res, _) = @http.request(
      "\{base}/api/items/\{it_item_id}",
      @http.Patch,
      json_headers(token="dta_employee"),
      "{\"status\":\"completed\",\"signoffNote\":\"尝试越权签收\"}",
    )
    assert_eq(forbid_res.code, 403)

    // IT user CAN sign off their own IT item -> 200!
    let (it_ok, _) = @http.request(
      "\{base}/api/items/\{it_item_id}",
      @http.Patch,
      json_headers(token="dta_it"),
      "{\"status\":\"completed\",\"signoffNote\":\"设备与Vault密钥已回收\"}",
    )
    assert_eq(it_ok.code, 200)

    // Complete all remaining mandatory items (skip optional item)
    for el in items {
      if el is Object(m) && @onboarding_server.json_bool(m, "mandatory", false) {
        let iid = @onboarding_server.json_str(m, "id", "")
        if iid == it_item_id {
          continue
        }
        let (ok_res, _) = @http.request(
          "\{base}/api/items/\{iid}",
          @http.Patch,
          json_headers(token="dta_admin"),
          "{\"status\":\"completed\",\"signoffNote\":\"核验完成\"}",
        )
        assert_eq(ok_res.code, 200)
      }
    }

    // Now complete offboarding -> MUST succeed with HTTP 200 even if optional item is still pending!
    let (done_res, done_body) = @http.post(
      "\{base}/api/processes/\{proc_id}/complete",
      "{\"note\":\"全部强制资产与权限已收回\"}",
      headers=json_headers(token="dta_admin"),
    )
    assert_eq(done_res.code, 200)
    let done_obj = parse_obj(done_body.text())
    let done_proc = match done_obj.get("process") {
      Some(Object(m)) => m
      _ => abort("missing done process")
    }
    assert_eq(done_proc.get("status"), Some(Json::string("completed")))
  })
}

///|
async test "probation evaluation lifecycle and role permission isolation" {
  with_test_server(skip_seed=true, async fn(_app, base, sent, _badges, _tasks) {
    // Create an onboarding process for employee 40 with manager 10 and mentor 20
    let payload =
      #|{
      #|  "processType": "onboarding",
      #|  "employeeUserId": 40,
      #|  "employeeName": "李星河新人",
      #|  "jobTitle": "前端工程师",
      #|  "departmentName": "产品部",
      #|  "startDate": "2026-01-01",
      #|  "probationEndDate": "2026-04-01",
      #|  "managerId": 10,
      #|  "managerName": "陈志远主管",
      #|  "mentorId": 20,
      #|  "mentorName": "陆明导师"
      #|}
    let (c_res, c_body) = @http.post(
      "\{base}/api/processes",
      payload,
      headers=json_headers(token="dta_admin"),
    )
    assert_eq(c_res.code, 201)
    let proc = match parse_obj(c_body.text()).get("process") {
      Some(Object(m)) => m
      _ => abort("missing process")
    }
    let pid = @onboarding_server.json_str(proc, "id", "")

    // Stranger cannot read process -> 403; cannot list it
    let (s_get, _) = @http.get(
      "\{base}/api/processes/\{pid}",
      headers=bearer_headers("dta_stranger"),
    )
    assert_eq(s_get.code, 403)
    let (s_list, s_list_body) = @http.get(
      "\{base}/api/processes",
      headers=bearer_headers("dta_stranger"),
    )
    assert_eq(s_list.code, 200)
    assert_eq(parse_obj(s_list_body.text()).get("total"), Some(Json::number(0.0)))

    // Non-admin cannot create templates -> 403
    let (tpl_forbid, _) = @http.post(
      "\{base}/api/templates",
      "{\"name\":\"非法模板\",\"processType\":\"onboarding\"}",
      headers=json_headers(token="dta_employee"),
    )
    assert_eq(tpl_forbid.code, 403)

    // 1. Employee submits self-review -> 200
    let (e_res, _) = @http.put(
      "\{base}/api/processes/\{pid}/probation",
      "{\"selfSummary\":\"独立交付3个核心模块\",\"selfAchievements\":\"性能提升40%\"}",
      headers=json_headers(token="dta_employee"),
    )
    assert_eq(e_res.code, 200)

    // 2. Employee tries to approve their own manager decision -> 403!
    let (e_forbid, _) = @http.put(
      "\{base}/api/processes/\{pid}/probation",
      "{\"decision\":\"early\",\"managerScorePerformance\":5}",
      headers=json_headers(token="dta_employee"),
    )
    assert_eq(e_forbid.code, 403)

    // 3. Mentor submits mentor comment -> 200
    let (mt_res, _) = @http.put(
      "\{base}/api/processes/\{pid}/probation",
      "{\"mentorComment\":\"学习速度极快，代码整洁\"}",
      headers=json_headers(token="dta_mentor"),
    )
    assert_eq(mt_res.code, 200)

    // 4. Manager extends probation -> updates probationEndDate & keeps probation_review
    let (ext_res, ext_body) = @http.put(
      "\{base}/api/processes/\{pid}/probation",
      "{\"managerScorePerformance\":3,\"managerScoreCollaboration\":4,\"managerScoreCulture\":4,\"managerComment\":\"再观察一个月\",\"decision\":\"extended\",\"extendedToDate\":\"2026-05-01\"}",
      headers=json_headers(token="dta_manager"),
    )
    assert_eq(ext_res.code, 200)
    let ext_proc = match parse_obj(ext_body.text()).get("process") {
      Some(Object(m)) => m
      _ => abort("missing ext proc")
    }
    assert_eq(ext_proc.get("status"), Some(Json::string("probation_review")))
    assert_eq(ext_proc.get("probationEndDate"), Some(Json::string("2026-05-01")))

    // 5. Manager approves regular -> archives as completed & notifies employee
    let prev_sent = sent.length()
    let (ok_res, ok_body) = @http.put(
      "\{base}/api/processes/\{pid}/probation",
      "{\"managerScorePerformance\":5,\"managerScoreCollaboration\":5,\"managerScoreCulture\":4,\"managerComment\":\"优秀，按期转正\",\"decision\":\"regular\"}",
      headers=json_headers(token="dta_manager"),
    )
    assert_eq(ok_res.code, 200)
    let ok_obj = parse_obj(ok_body.text())
    let ok_proc = match ok_obj.get("process") {
      Some(Object(m)) => m
      _ => abort("missing ok proc")
    }
    assert_eq(ok_proc.get("status"), Some(Json::string("completed")))
    assert_eq(ok_proc.get("probationDecision"), Some(Json::string("regular")))
    assert_true(sent.length() > prev_sent)
  })
}

///|
async test "attachment XSS guard, 60s single-use short link, export, and reminder scan" {
  with_test_server(skip_seed=false, async fn(app, base, sent, badges, _tasks) {
    let pid = "proc_seed_onboard_1"
    let boundary = "----OnboardingTestBoundary123"

    // 1. Block SVG upload -> 400
    let svg_body = build_multipart_body(
      boundary,
      [],
      file_part=(
        "file",
        "xss.svg",
        "image/svg+xml",
        @utf8.encode("<svg onload=alert(1)></svg>"),
      ),
    )
    let (svg_res, _) = @http.post(
      "\{base}/api/processes/\{pid}/attachments",
      svg_body,
      headers=multipart_headers(boundary, token="dta_admin"),
    )
    assert_eq(svg_res.code, 400)

    // 2. Block HTML upload -> 400
    let html_body = build_multipart_body(
      boundary,
      [],
      file_part=(
        "file",
        "evil.html",
        "text/html",
        @utf8.encode("<!doctype html><script>alert(1)</script>"),
      ),
    )
    let (html_res, _) = @http.post(
      "\{base}/api/processes/\{pid}/attachments",
      html_body,
      headers=multipart_headers(boundary, token="dta_admin"),
    )
    assert_eq(html_res.code, 400)

    // 3. Block disguised script inside .pdf -> 400
    let fake_pdf_body = build_multipart_body(
      boundary,
      [],
      file_part=(
        "file",
        "fake.pdf",
        "application/pdf",
        @utf8.encode("%PDF-1.4\n<script>alert('xss')</script>"),
      ),
    )
    let (fake_res, _) = @http.post(
      "\{base}/api/processes/\{pid}/attachments",
      fake_pdf_body,
      headers=multipart_headers(boundary, token="dta_admin"),
    )
    assert_eq(fake_res.code, 400)

    // 4. Allow valid PDF -> 201, sign 60s single-use short link
    let valid_pdf = @utf8.encode("%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF\n")
    let ok_pdf_body = build_multipart_body(
      boundary,
      [],
      file_part=("file", "signed-nda.pdf", "application/pdf", valid_pdf),
    )
    let (up_res, up_body) = @http.post(
      "\{base}/api/processes/\{pid}/attachments",
      ok_pdf_body,
      headers=multipart_headers(boundary, token="dta_admin"),
    )
    assert_eq(up_res.code, 201)
    let att = match parse_obj(up_body.text()).get("attachment") {
      Some(Object(m)) => m
      _ => abort("missing attachment")
    }
    let att_id = @onboarding_server.json_str(att, "id", "")

    let (sign_res, sign_body) = @http.post(
      "\{base}/api/attachments/\{att_id}/sign",
      "{\"inline\":true}",
      headers=json_headers(token="dta_admin"),
    )
    assert_eq(sign_res.code, 200)
    let dl_url = @onboarding_server.json_str(
      parse_obj(sign_body.text()),
      "url",
      "",
    )
    assert_true(dl_url.has_prefix("/apps/onboarding/api/downloads/"))

    // First GET succeeds with security headers
    let (dl1, dl1_body) = @http.get("\{base}\{dl_url}")
    assert_eq(dl1.code, 200)
    assert_eq(
      dl1.headers.get(@http.CaseInsensitiveString("x-content-type-options")),
      Some("nosniff"),
    )
    assert_true(dl1_body.text().has_prefix("%PDF-1.4"))

    // Second GET returns 404 (one-time token consumed!)
    let (dl2, _) = @http.get("\{base}\{dl_url}")
    assert_eq(dl2.code, 404)

    // 5. Dual-sheet .xlsx export short link + CSV fallback
    let (exp_res, exp_body) = @http.post(
      "\{base}/api/exports",
      "{}",
      headers=json_headers(token="dta_admin"),
    )
    assert_eq(exp_res.code, 200)
    let exp_url = @onboarding_server.json_str(
      parse_obj(exp_body.text()),
      "url",
      "",
    )
    let (csv_dl, csv_body) = @http.get("\{base}\{exp_url}")
    assert_eq(csv_dl.code, 200)
    assert_true(csv_body.text().contains("周子轩"))

    // 6. Dashboard stats + periodic reminder scan deduplication
    let (dash_res, dash_body) = @http.get(
      "\{base}/api/dashboard",
      headers=bearer_headers("dta_admin"),
    )
    assert_eq(dash_res.code, 200)
    let dash_obj = parse_obj(dash_body.text())
    assert_eq(dash_obj.get("activeOnboarding"), Some(Json::number(2.0)))
    assert_eq(dash_obj.get("probationDueSoon"), Some(Json::number(1.0)))
    assert_eq(dash_obj.get("activeOffboarding"), Some(Json::number(1.0)))

    let scan1 = app.run_reminder_scan()
    assert_true(scan1.scanned_processes >= 3)
    assert_eq(scan1.probation_alerts, 1)
    let scan2 = app.run_reminder_scan()
    // Deduplicated on second run!
    assert_eq(scan2.probation_alerts, 0)
    let _ = sent
    assert_true(badges.length() >= 0)
  })
}

///|
async test "unified-search supports hits, empty term, pagination, permission isolation, lang and tag limits" {
  with_test_server(skip_seed=false, async fn(_app, base, _sent, _badges, _tasks) {
    // 1. Unauthenticated request -> 401
    let (unauth_res, _) = @http.get("\{base}/api/unified-search?term=周子轩")
    assert_eq(unauth_res.code, 401)

    // 2. Empty term -> empty entries, isPaginated=false, cursor=null
    let (empty_res, empty_body) = @http.get(
      "\{base}/api/unified-search?term=&limit=10",
      headers=bearer_headers("dta_admin"),
    )
    assert_eq(empty_res.code, 200)
    let empty_obj = parse_obj(empty_body.text())
    let empty_entries = match empty_obj.get("entries") {
      Some(Array(a)) => a
      _ => abort("missing entries")
    }
    assert_eq(empty_entries.length(), 0)
    assert_eq(empty_obj.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(empty_obj.get("cursor"), Some(Json::null()))

    // 3. Create a private process for employee 40 (manager 10, mentor 20, IT 30)
    let create_payload =
      #|{
      #|  "processType": "onboarding",
      #|  "employeeUserId": 40,
      #|  "employeeName": "李星河专属",
      #|  "jobTitle": "安全架构师",
      #|  "departmentName": "安全部",
      #|  "templateId": "tpl_rd_onboarding",
      #|  "startDate": "2026-07-01",
      #|  "managerId": 10,
      #|  "managerName": "陈志远主管",
      #|  "mentorId": 20,
      #|  "mentorName": "陆明导师",
      #|  "itId": 30,
      #|  "itName": "王磊IT"
      #|}
    let (c_res, c_body) = @http.post(
      "\{base}/api/processes",
      create_payload,
      headers=json_headers(token="dta_admin"),
    )
    assert_eq(c_res.code, 201)
    let created_proc = match parse_obj(c_body.text()).get("process") {
      Some(Object(m)) => m
      _ => abort("missing created process")
    }
    let created_pid = @onboarding_server.json_str(created_proc, "id", "")

    // 4. Admin searches by employee name -> hits process, verifies schema, flat query, tags <= 3 and valid tones
    let (hit_res, hit_body) = @http.get(
      "\{base}/api/unified-search?term=%E6%9D%8E%E6%98%9F%E6%B2%B3%E4%B8%93%E5%B1%9E&limit=10",
      headers=bearer_headers("dta_admin"),
    )
    assert_eq(hit_res.code, 200)
    let hit_obj = parse_obj(hit_body.text())
    let hit_entries = match hit_obj.get("entries") {
      Some(Array(a)) => a
      _ => abort("missing hit entries")
    }
    assert_eq(hit_entries.length(), 1)
    let e0 = match hit_entries[0] {
      Object(m) => m
      _ => abort("entry not object")
    }
    assert_eq(e0.get("id"), Some(Json::string(created_pid)))
    assert_true(@onboarding_server.json_str(e0, "title", "").contains("李星河专属"))
    assert_true(@onboarding_server.json_str(e0, "desc", "").contains("安全部"))
    assert_eq(e0.get("icon"), Some(Json::string("")))
    assert_true(@onboarding_server.json_str(e0, "activity", "") != "")
    let open_obj = match e0.get("open") {
      Some(Object(m)) => m
      _ => abort("missing open")
    }
    assert_eq(open_obj.get("key"), Some(Json::string("home")))
    let open_q = match open_obj.get("query") {
      Some(Object(m)) => m
      _ => abort("missing open.query")
    }
    assert_eq(open_q.get("processId"), Some(Json::string(created_pid)))
    let tags = match e0.get("tags") {
      Some(Array(a)) => a
      _ => abort("missing tags")
    }
    assert_true(tags.length() >= 1 && tags.length() <= 3)
    for t in tags {
      match t {
        Object(tm) => {
          let tone = @onboarding_server.json_str(tm, "tone", "")
          assert_true(
            tone == "success" ||
            tone == "danger" ||
            tone == "warning" ||
            tone == "info" ||
            tone == "muted",
          )
        }
        _ => abort("tag must be object")
      }
    }

    // 5. Permission isolation:
    //    - employee, manager, mentor, IT CAN see the process
    //    - stranger CANNOT see the process (0 entries)
    for tok in ["dta_employee", "dta_manager", "dta_mentor", "dta_it"] {
      let (p_res, p_body) = @http.get(
        "\{base}/api/unified-search?q=%E6%9D%8E%E6%98%9F%E6%B2%B3%E4%B8%93%E5%B1%9E",
        headers=bearer_headers(tok),
      )
      assert_eq(p_res.code, 200)
      let arr = match parse_obj(p_body.text()).get("entries") {
        Some(Array(a)) => a
        _ => abort("missing entries")
      }
      assert_eq(arr.length(), 1)
    }
    let (s_res, s_body) = @http.get(
      "\{base}/api/unified-search?term=%E6%9D%8E%E6%98%9F%E6%B2%B3%E4%B8%93%E5%B1%9E",
      headers=bearer_headers("dta_stranger"),
    )
    assert_eq(s_res.code, 200)
    let s_entries = match parse_obj(s_body.text()).get("entries") {
      Some(Array(a)) => a
      _ => abort("missing entries")
    }
    assert_eq(s_entries.length(), 0)

    // Stranger also cannot see seed processes (e.g. 周子轩, 林诗雨, 陈浩然)
    let (s_seed_res, s_seed_body) = @http.get(
      "\{base}/api/unified-search?term=%E9%99%88%E6%B5%A9%E7%84%B6",
      headers=bearer_headers("dta_stranger"),
    )
    assert_eq(s_seed_res.code, 200)
    let s_seed_entries = match parse_obj(s_seed_body.text()).get("entries") {
      Some(Array(a)) => a
      _ => abort("missing entries")
    }
    assert_eq(s_seed_entries.length(), 0)

    // 6. Pagination & cursor: admin searching "入职" hits multiple processes + templates
    let (pg1_res, pg1_body) = @http.get(
      "\{base}/api/unified-search?term=%E5%85%A5%E8%81%8C&limit=2&cursor=0",
      headers=bearer_headers("dta_admin"),
    )
    assert_eq(pg1_res.code, 200)
    let pg1_obj = parse_obj(pg1_body.text())
    let pg1_entries = match pg1_obj.get("entries") {
      Some(Array(a)) => a
      _ => abort("missing pg1 entries")
    }
    assert_eq(pg1_entries.length(), 2)
    assert_eq(pg1_obj.get("isPaginated"), Some(Json::boolean(true)))
    assert_eq(pg1_obj.get("cursor"), Some(Json::string("2")))

    let (pg2_res, pg2_body) = @http.get(
      "\{base}/api/unified-search?term=%E5%85%A5%E8%81%8C&limit=2&cursor=2",
      headers=bearer_headers("dta_admin"),
    )
    assert_eq(pg2_res.code, 200)
    let pg2_obj = parse_obj(pg2_body.text())
    let pg2_entries = match pg2_obj.get("entries") {
      Some(Array(a)) => a
      _ => abort("missing pg2 entries")
    }
    assert_true(pg2_entries.length() >= 1)

    // Cursor past end -> empty entries, isPaginated=false, cursor=null
    let (end_res, end_body) = @http.get(
      "\{base}/api/unified-search?term=%E5%85%A5%E8%81%8C&limit=2&cursor=999",
      headers=bearer_headers("dta_admin"),
    )
    assert_eq(end_res.code, 200)
    let end_obj = parse_obj(end_body.text())
    let end_entries = match end_obj.get("entries") {
      Some(Array(a)) => a
      _ => abort("missing end entries")
    }
    assert_eq(end_entries.length(), 0)
    assert_eq(end_obj.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(end_obj.get("cursor"), Some(Json::null()))

    // 7. Accept-Language: en returns English tags
    let en_h = bearer_headers("dta_admin")
    en_h[@http.CaseInsensitiveString("Accept-Language")] = "en-US,en;q=0.9"
    let (en_res, en_body) = @http.get(
      "\{base}/api/unified-search?term=offboarding&limit=5",
      headers=en_h,
    )
    assert_eq(en_res.code, 200)
    let en_entries = match parse_obj(en_body.text()).get("entries") {
      Some(Array(a)) => a
      _ => abort("missing en entries")
    }
    assert_true(en_entries.length() >= 1)
    let en0 = match en_entries[0] {
      Object(m) => m
      _ => abort("en0 not object")
    }
    assert_true(@onboarding_server.json_str(en0, "title", "").contains("Offboarding"))
    let en_tags = match en0.get("tags") {
      Some(Array(a)) => a
      _ => abort("missing en tags")
    }
    assert_true(en_tags.length() <= 3)
    match en_tags[0] {
      Object(tm) =>
        assert_eq(tm.get("name"), Some(Json::string("Offboarding")))
      _ => abort("en tag0 not object")
    }
  })
}
