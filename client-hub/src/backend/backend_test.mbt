///|
fn make_test_user(is_admin~ : Bool = true) -> @client_hub_server.AuthUser {
  {
    userid: 101,
    nickname: "交付经理",
    email: "pm@example.com",
    userimg: "",
    is_admin,
    token: "test-token",
  }
}

///|
test "passcode salted SHA-256 hashing and constant-time verification" {
  let h = @client_hub_server.hash_passcode_with_salt("salt1234", "portal-2026")
  assert_true(@client_hub_server.verify_passcode_hash(h, "portal-2026"))
  assert_false(@client_hub_server.verify_passcode_hash(h, "wrong-code"))
  assert_false(@client_hub_server.verify_passcode_hash(h, ""))
  // Empty hash means no passcode required
  assert_true(@client_hub_server.verify_passcode_hash("", ""))
}

///|
test "external deliverable URL SSRF protection" {
  let ok = @client_hub_server.validate_external_url(
    "https://example.com/deliverables/v2",
  )
  assert_eq(ok, "https://example.com/deliverables/v2")

  let blocked_urls = [
    "javascript:alert(1)",
    "file:///etc/passwd",
    "http://127.0.0.1:8080/internal",
    "http://10.0.0.5/secret",
    "http://169.254.169.254/latest/meta-data/",
  ]
  for u in blocked_urls {
    let blocked = try {
      let _ = @client_hub_server.validate_external_url(u)
      false
    } catch {
      _ => true
    }
    assert_true(blocked)
  }
}

///|
test "store CRUD, visibility isolation, milestone online acceptance and download audit" {
  let store = @client_hub_server.Store::open(":memory:", skip_seed=false)
  defer store.close()

  // Seed data should include 3 projects with valid 4-digit year ISO timestamps
  let seeded = store.list_projects()
  assert_eq(seeded.length(), 3)
  assert_true(seeded[0].created_at.has_prefix("20"))
  let seeded_ms = store.list_milestones("prj-yunfan-01")
  assert_true(seeded_ms[0].accepted_at.has_prefix("20"))
  let kpi = store.get_kpi_summary()
  assert_eq(kpi.total_projects, 3)
  assert_true(kpi.pending_acceptances >= 2)
  assert_true(kpi.delivered_packages >= 5)

  // Visibility isolation: prj-yunfan-01 has 2 updates total, only 1 client-visible
  let all_updates = store.list_updates("prj-yunfan-01", client_only=false)
  let pub_updates = store.list_updates("prj-yunfan-01", client_only=true)
  assert_eq(all_updates.length(), 2)
  assert_eq(pub_updates.length(), 1)
  assert_eq(pub_updates[0].visibility, "client")

  let user = make_test_user()
  let pass_hash = @client_hub_server.hash_passcode_with_salt("testsalt", "9988")
  let created = store.create_project(
    "prj-test-1",
    "tok-test-1",
    pass_hash,
    {
      name: "新零售中台重构",
      client_name: "星河商业集团",
      contact_name: "赵明",
      contact_email: "zhao@xinghe.example",
      description: "订单与会员系统升级",
      welcome_message: "欢迎访问项目门户",
      accent_color: "#2A74E8",
      status: "delivering",
      owner_id: 101,
      owner_name: "交付经理",
      portal_enabled: true,
      passcode: "9988",
      clear_passcode: false,
      expires_at: "",
      template_id: "",
    },
    user,
  )
  assert_eq(created.share_token, "tok-test-1")
  assert_true(
    @client_hub_server.verify_passcode_hash(created.passcode_hash, "9988"),
  )

  // Reset token invalidates old token
  let rotated = store.reset_project_token("prj-test-1", "tok-test-2")
  assert_eq(rotated.share_token, "tok-test-2")
  assert_true(store.get_project_by_token("tok-test-1") is None)
  assert_true(store.get_project_by_token("tok-test-2") is Some(_))

  // Create milestone & submit client online approval
  let ms = store.create_milestone(
    "ms-test-1",
    "prj-test-1",
    {
      title: "阶段一原型确认",
      description: "确认核心业务流程",
      due_date: "2026-12-31",
      owner_id: 101,
      owner_name: "交付经理",
      status: "pending_acceptance",
      sort_order: 1,
    },
    user,
  )
  assert_eq(ms.status, "pending_acceptance")

  let approved = store.submit_milestone_acceptance(
    "prj-test-1",
    "ms-test-1",
    "upd-acc-1",
    {
      action: "approve",
      signer_name: "赵明",
      note: "已确认原型细节，同意进入研发",
      signature_type: "typed",
      signature_data: "赵明 · 星河商业",
    },
  )
  assert_eq(approved.status, "approved")
  assert_eq(approved.accepted_by, "赵明")
  assert_true(approved.accepted_at != "")

  // Auto synced update created
  let synced_updates = store.list_updates("prj-test-1", client_only=true)
  assert_eq(synced_updates.length(), 1)
  assert_eq(synced_updates[0].kind, "acceptance")

  // Create deliverable and record download audit
  let del = store.create_deliverable({
    id: "del-test-1",
    project_id: "prj-test-1",
    milestone_id: "ms-test-1",
    package_name: "原型交付包",
    title: "核心流程图",
    version: "v1.0",
    description: "业务泳道图",
    kind: "link",
    file_name: "",
    stored_name: "",
    mime_type: "",
    file_size: 0,
    external_url: "https://example.com/flow",
    download_count: 0,
    uploaded_by: 101,
    uploaded_by_name: "交付经理",
    created_at: @plugin_kit.now_iso(),
  })
  store.record_download(
    "dl-test-1",
    del,
    "client",
    "赵明",
    "203.0.113.10",
    "TestAgent/1.0",
  )
  let logs = store.list_download_logs("prj-test-1")
  assert_eq(logs.length(), 1)
  assert_eq(logs[0].actor_name, "赵明")

  // Two-way comments & mark read
  let _ = store.create_comment(
    "cmt-1",
    "prj-test-1",
    "ms-test-1",
    "client",
    0,
    "赵明",
    "请问下周什么时候提测？",
  )
  let p_before = store.get_project_by_id("prj-test-1").unwrap()
  assert_eq(p_before.unread_client_comments, 1)
  store.mark_comments_read("prj-test-1")
  let p_after = store.get_project_by_id("prj-test-1").unwrap()
  assert_eq(p_after.unread_client_comments, 0)
}

///|
async test "HTTP end-to-end public portal passcode gate, acceptance, download and internal API" {
  let tmp_dir = "/tmp/client-hub-test-\{@plugin_kit.random_hex(6)}"
  @fs.mkdir("\{tmp_dir}/assets", permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file("\{tmp_dir}/index.html", @utf8.encode("<html><body>SPA</body></html>"))
  @fs.write_file("\{tmp_dir}/assets/test.js", @utf8.encode("console.log('ok')"))
  let app = @client_hub_server.AppState::init({
    db_path: ":memory:",
    uploads_dir: tmp_dir,
    static_dir: tmp_dir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "client-hub",
    app_secret: "",
    admin_user_ids: [101],
    skip_seed: false,
    version: "0.1.0",
    dev_bypass_auth: false,
  })
  defer app.close()
  app.ensure_seed_files()
  app.set_auth_hook(
    Some(fn(tok) {
      if tok == "valid-token" {
        Some(make_test_user())
      } else {
        None
      }
    }),
  )

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  defer srv.close()
  let port = srv.addr.port()
  let base = "http://127.0.0.1:\{port}"

  @async.with_task_group(async fn(group) {
    group.spawn_bg(no_wait=true, async fn() { app.serve(srv) })

    // 1. Health endpoint & static asset MIME verification
    let (h_resp, _) = @http.get("\{base}/api/health")
    assert_eq(h_resp.code, 200)
    let (js_resp, js_body) = @http.get("\{base}/assets/test.js")
    assert_eq(js_resp.code, 200)
    assert_true(js_body.text().contains("console.log('ok')"))
    let (spa_resp, spa_body) = @http.get("\{base}/p/demo-yunfan-2026")
    assert_eq(spa_resp.code, 200)
    assert_true(spa_body.text().contains("SPA"))

    // 2. Unauthorized internal call rejected
    let (unauth_resp, _) = @http.get("\{base}/api/projects")
    assert_eq(unauth_resp.code, 401)

    // 3. Authenticated internal projects list
    let auth_headers : Map[@http.CaseInsensitiveString, String] = Map([])
    auth_headers[@http.CaseInsensitiveString("Authorization")] = "Bearer valid-token"
    let (list_resp, list_body) = @http.get(
      "\{base}/api/projects",
      headers=auth_headers,
    )
    assert_eq(list_resp.code, 200)
    assert_true(list_body.text().contains("demo-yunfan-2026"))

    // 4. Public portal with passcode returns status="locked" without passcode
    let (locked_resp, locked_body) = @http.get(
      "\{base}/api/public/portal/demo-yunfan-2026",
    )
    assert_eq(locked_resp.code, 200)
    assert_true(locked_body.text().contains("\"status\":\"locked\""))
    assert_false(locked_body.text().contains("仅内部可见"))

    // 5. Wrong passcode rejected on /verify
    let json_headers : Map[@http.CaseInsensitiveString, String] = Map([])
    json_headers[@http.CaseInsensitiveString("Content-Type")] = "application/json"
    let (bad_resp, _) = @http.post(
      "\{base}/api/public/portal/demo-yunfan-2026/verify",
      "{\"passcode\":\"0000\"}",
      headers=json_headers,
    )
    assert_eq(bad_resp.code, 403)

    // 6. Correct passcode unlocks portal & strips internal updates
    let pass_headers : Map[@http.CaseInsensitiveString, String] = Map([])
    pass_headers[@http.CaseInsensitiveString("X-Portal-Passcode")] = "2026"
    let (ok_resp, ok_body) = @http.get(
      "\{base}/api/public/portal/demo-yunfan-2026",
      headers=pass_headers,
    )
    assert_eq(ok_resp.code, 200)
    let ok_text = ok_body.text()
    assert_true(ok_text.contains("\"status\":\"ok\""))
    assert_true(ok_text.contains("第 3 周交付周报"))
    assert_false(ok_text.contains("仅内部可见"))

    // 7. Public deliverable download works & records audit
    let (dl_resp, dl_body) = @http.get(
      "\{base}/api/public/portal/demo-yunfan-2026/deliverables/del-yf-1/download?passcode=2026&visitor=E2EClient",
    )
    assert_eq(dl_resp.code, 200)
    assert_true(dl_body.text().contains("YUNFAN BRAND SYSTEM"))

    // 8. Public milestone online acceptance works
    let pass_json_headers : Map[@http.CaseInsensitiveString, String] = Map([])
    pass_json_headers[@http.CaseInsensitiveString("Content-Type")] = "application/json"
    pass_json_headers[@http.CaseInsensitiveString("X-Portal-Passcode")] = "2026"
    let (acc_resp, acc_body) = @http.post(
      "\{base}/api/public/portal/demo-yunfan-2026/milestones/ms-yf-2/accept",
      "{\"action\":\"approve\",\"signerName\":\"林嘉言\",\"note\":\"验收通过\",\"signatureType\":\"typed\",\"signatureData\":\"林嘉言\"}",
      headers=pass_json_headers,
    )
    assert_eq(acc_resp.code, 200)
    assert_true(acc_body.text().contains("\"status\":\"approved\""))

    // 9. Public client comment works
    let (cmt_resp, cmt_body) = @http.post(
      "\{base}/api/public/portal/demo-yunfan-2026/comments",
      "{\"authorName\":\"林嘉言\",\"content\":\"请安排下周上线\"}",
      headers=pass_json_headers,
    )
    assert_eq(cmt_resp.code, 201)
    assert_true(cmt_body.text().contains("请安排下周上线"))

    // 10. Template library endpoints & create project from template
    let (tpl_resp, tpl_body) = @http.get(
      "\{base}/api/templates",
      headers=auth_headers,
    )
    assert_eq(tpl_resp.code, 200)
    assert_true(tpl_body.text().contains("tpl-builtin-software"))
    assert_true(tpl_body.text().contains("tpl-builtin-brand"))
    assert_true(tpl_body.text().contains("tpl-builtin-consulting"))
    assert_true(tpl_body.text().contains("tpl-builtin-event"))

    let auth_json_headers : Map[@http.CaseInsensitiveString, String] = Map([])
    auth_json_headers[@http.CaseInsensitiveString("Authorization")] = "Bearer valid-token"
    auth_json_headers[@http.CaseInsensitiveString("Content-Type")] = "application/json"

    let (create_from_tpl_resp, create_from_tpl_body) = @http.post(
      "\{base}/api/projects",
      "{\"name\":\"模板快速建站项目\",\"clientName\":\"飞跃科技\",\"templateId\":\"tpl-builtin-brand\",\"accentColor\":\"#7C3AED\",\"welcomeMessage\":\"欢迎体验\"}",
      headers=auth_json_headers,
    )
    assert_eq(create_from_tpl_resp.code, 201)
    let created_text = create_from_tpl_body.text()
    assert_true(created_text.contains("\"milestoneTotal\":4"))
    assert_true(created_text.contains("\"requestTotal\":4"))

    // 11. Public client request upload validation (reject bad ext, accept valid md)
    let bad_b64 = @plugin_kit.base64_encode(@utf8.encode("#!/bin/sh\necho hi"))
    let (bad_up_resp, _) = @http.post(
      "\{base}/api/public/portal/demo-yunfan-2026/requests/req-yf-3/submit",
      "{\"submittedBy\":\"林嘉言\",\"note\":\"脚本\",\"fileName\":\"evil.sh\",\"mimeType\":\"text/plain\",\"dataBase64\":\"\{bad_b64}\"}",
      headers=pass_json_headers,
    )
    assert_eq(bad_up_resp.code, 400)

    let ok_b64 = @plugin_kit.base64_encode(@utf8.encode("# 域名解析与证书资料\n域名：yunfan.example\n"))
    let (ok_up_resp, ok_up_body) = @http.post(
      "\{base}/api/public/portal/demo-yunfan-2026/requests/req-yf-3/submit",
      "{\"submittedBy\":\"林嘉言\",\"note\":\"已上传域名配置说明\",\"fileName\":\"domain-dns.md\",\"mimeType\":\"text/markdown\",\"dataBase64\":\"\{ok_b64}\"}",
      headers=pass_json_headers,
    )
    assert_eq(ok_up_resp.code, 200)
    assert_true(ok_up_body.text().contains("\"status\":\"submitted\""))
    assert_true(ok_up_body.text().contains("domain-dns.md"))

    // 12. Internal review: request_revision requires note, then approve works
    let (rev_no_note, _) = @http.post(
      "\{base}/api/projects/prj-yunfan-01/requests/req-yf-3/review",
      "{\"action\":\"request_revision\",\"reviewNote\":\"\"}",
      headers=auth_json_headers,
    )
    assert_eq(rev_no_note.code, 400)

    let (rev_ok, rev_body) = @http.post(
      "\{base}/api/projects/prj-yunfan-01/requests/req-yf-3/review",
      "{\"action\":\"request_revision\",\"reviewNote\":\"请补充 ICP 备案号\"}",
      headers=auth_json_headers,
    )
    assert_eq(rev_ok.code, 200)
    assert_true(rev_body.text().contains("\"status\":\"revision_requested\""))

    let (app_ok, app_body) = @http.post(
      "\{base}/api/projects/prj-yunfan-01/requests/req-yf-3/review",
      "{\"action\":\"approve\",\"reviewNote\":\"核验收齐\"}",
      headers=auth_json_headers,
    )
    assert_eq(app_ok.code, 200)
    assert_true(app_body.text().contains("\"status\":\"approved\""))

    // 13. Internal project detail returns clientRequests & portalVisits
    let (det_resp, det_body) = @http.get(
      "\{base}/api/projects/prj-yunfan-01",
      headers=auth_headers,
    )
    assert_eq(det_resp.code, 200)
    let det_text = det_body.text()
    assert_true(det_text.contains("\"clientRequests\""))
    assert_true(det_text.contains("\"portalVisits\""))
    assert_true(det_text.contains("\"lastClientVisitAt\""))

    // 14. Save project as custom template & delete custom template (builtin protected)
    let (sat_resp, sat_body) = @http.post(
      "\{base}/api/projects/prj-yunfan-01/save-as-template",
      "{\"name\":\"云帆复刻模板\",\"description\":\"从现有项目提取\",\"category\":\"brand\"}",
      headers=auth_json_headers,
    )
    assert_eq(sat_resp.code, 201)
    assert_true(sat_body.text().contains("云帆复刻模板"))

    let (del_builtin_resp, _) = @http.request(
      "\{base}/api/templates/tpl-builtin-software",
      @http.Delete,
      auth_headers,
      "",
    )
    assert_eq(del_builtin_resp.code, 403)
  })
}

///|
test "templates CRUD, save project as template, client requests lifecycle and portal visits" {
  let store = @client_hub_server.Store::open(":memory:", skip_seed=false)
  defer store.close()

  // 4 built-in industry templates exist
  let tpls = store.list_templates()
  assert_eq(tpls.length(), 4)
  assert_true(tpls[0].is_builtin)

  let user = make_test_user()
  // Create custom template
  let custom = store.create_template(
    "tpl-custom-1",
    {
      name: "移动端 App 交付模板",
      category: "software",
      description: "iOS/Android 双端研发标准交付",
      accent_color: "#0EA5A4",
      welcome_message: "欢迎访问 App 交付门户",
      milestones: [
        { title: "需求冻结", description: "PRD 确认", offset_days: 5 },
        { title: "商店提审", description: "上架确认", offset_days: 30 },
      ],
      requests: [
        {
          title: "提供开发者账号",
          description: "App Store 协作者邀请",
          kind: "confirm_only",
          required: true,
          offset_days: 2,
        },
      ],
    },
    user,
  )
  assert_eq(custom.milestones.length(), 2)
  assert_eq(custom.requests.length(), 1)
  assert_false(custom.is_builtin)

  // Update custom template
  let updated_tpl = store.update_template(
    "tpl-custom-1",
    {
      name: "移动端 App 交付模板 v2",
      category: "software",
      description: "已更新",
      accent_color: "#16A34A",
      welcome_message: "欢迎",
      milestones: custom.milestones,
      requests: custom.requests,
    },
  )
  assert_eq(updated_tpl.name, "移动端 App 交付模板 v2")

  // Create project & apply template
  let prj = store.create_project(
    "prj-tpl-01",
    "tok-tpl-01",
    "",
    {
      name: "极光 App 研发",
      client_name: "极光出行",
      contact_name: "陈晨",
      contact_email: "chen@jiguang.example",
      description: "出行 App",
      welcome_message: updated_tpl.welcome_message,
      accent_color: updated_tpl.accent_color,
      status: "delivering",
      owner_id: 101,
      owner_name: "交付经理",
      portal_enabled: true,
      passcode: "",
      clear_passcode: false,
      expires_at: "",
      template_id: "tpl-custom-1",
    },
    user,
  )
  store.apply_template_to_project(prj, "tpl-custom-1", user, "abc12")
  let refreshed = store.get_project_by_id("prj-tpl-01").unwrap()
  assert_eq(refreshed.milestone_total, 2)
  assert_eq(refreshed.request_total, 1)

  // Portal visit recording updates both portal_visits count and last_visit_at
  store.record_portal_visit(
    "vis-test-1",
    "prj-tpl-01",
    "陈晨",
    "198.51.100.7",
    "Mozilla/5.0",
  )
  let after_visit = store.get_project_by_id("prj-tpl-01").unwrap()
  assert_eq(after_visit.portal_visits, 1)
  assert_true(after_visit.last_visit_at.has_prefix("20"))
  let visits = store.list_portal_visits("prj-tpl-01")
  assert_eq(visits.length(), 1)
  assert_eq(visits[0].visitor_name, "陈晨")

  // Save project as template
  let saved_tpl = store.save_project_as_template(
    "tpl-saved-1",
    "prj-tpl-01",
    "极光复刻模板",
    "测试另存",
    "custom",
    user,
  )
  assert_eq(saved_tpl.milestones.length(), 2)
  assert_eq(saved_tpl.requests.length(), 1)

  // Delete custom template succeeds; deleting built-in fails
  store.delete_template("tpl-custom-1")
  assert_true(store.get_template("tpl-custom-1") is None)
  let builtin_del_failed = try {
    store.delete_template("tpl-builtin-software")
    false
  } catch {
    _ => true
  }
  assert_true(builtin_del_failed)
}

///|
async test "idempotent smooth SQLite migration from legacy 0.1.0 database without data loss" {
  let db_path = "/tmp/client-hub-legacy-mig-\{@plugin_kit.random_hex(6)}.db"
  defer (@fs.remove(db_path) catch { _ => () })

  // Create a legacy 0.1.0 SQLite DB (missing last_visit_at column and missing new tables)
  let legacy_conn = @sqlite3.Connection::open(db_path)
  let legacy_sql =
    #|CREATE TABLE projects (
    #|  id TEXT PRIMARY KEY,
    #|  name TEXT NOT NULL,
    #|  client_name TEXT NOT NULL,
    #|  contact_name TEXT NOT NULL DEFAULT '',
    #|  contact_email TEXT NOT NULL DEFAULT '',
    #|  description TEXT NOT NULL DEFAULT '',
    #|  welcome_message TEXT NOT NULL DEFAULT '',
    #|  accent_color TEXT NOT NULL DEFAULT '#2A74E8',
    #|  status TEXT NOT NULL DEFAULT 'delivering',
    #|  owner_id INTEGER NOT NULL DEFAULT 0,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  share_token TEXT NOT NULL UNIQUE,
    #|  portal_enabled INTEGER NOT NULL DEFAULT 1,
    #|  passcode_hash TEXT NOT NULL DEFAULT '',
    #|  expires_at TEXT NOT NULL DEFAULT '',
    #|  portal_visits INTEGER NOT NULL DEFAULT 0,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|INSERT INTO projects VALUES (
    #|  'prj-legacy-99', '老版本真实客户项目', '蓝海工业集团', '王总', 'wang@lanhai.example',
    #|  '老库已有项目不得丢失', '欢迎访问', '#2A74E8', 'delivering', 1, '陈默',
    #|  'legacy-tok-99', 1, '', '', 7, 1, '陈默', '2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z'
    #|);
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

  // First open: should smoothly migrate legacy DB without losing existing project
  let store1 = @client_hub_server.Store::open(db_path, skip_seed=false)
  let projects1 = store1.list_projects()
  assert_eq(projects1.length(), 1)
  assert_eq(projects1[0].id, "prj-legacy-99")
  assert_eq(projects1[0].name, "老版本真实客户项目")
  assert_eq(projects1[0].portal_visits, 7)
  assert_eq(projects1[0].last_visit_at, "")
  let templates1 = store1.list_templates()
  assert_eq(templates1.length(), 4)
  store1.close()

  // Second open: must be 100% idempotent (no duplicate column error, no duplicate templates)
  let store2 = @client_hub_server.Store::open(db_path, skip_seed=false)
  defer store2.close()
  let projects2 = store2.list_projects()
  assert_eq(projects2.length(), 1)
  assert_eq(projects2[0].id, "prj-legacy-99")
  assert_eq(store2.list_templates().length(), 4)
}

///|
async test "unified-search: auth, multi-entity hits, pagination, i18n, contract" {
  let tmp_dir = "/tmp/client-hub-search-test-\{@plugin_kit.random_hex(6)}"
  @fs.mkdir(tmp_dir, permission=0o755, recursive=true, allow_exist=true)
  let app = @client_hub_server.AppState::init({
    db_path: ":memory:",
    uploads_dir: tmp_dir,
    static_dir: tmp_dir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "client-hub",
    app_secret: "",
    admin_user_ids: [101],
    skip_seed: false,
    version: "0.1.0",
    dev_bypass_auth: false,
  })
  defer app.close()
  app.set_auth_hook(
    Some(fn(tok) {
      if tok == "member-tok" {
        Some(make_test_user(is_admin=false))
      } else if tok == "admin-tok" {
        Some(make_test_user(is_admin=true))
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
    let base = "http://127.0.0.1:\{port}"

    // 1) Unauthenticated -> 401
    let (r_unauth, _) = @http.get("\{base}/apps/client-hub/api/unified-search?term=云帆")
    assert_eq(r_unauth.code, 401)

    let member_h : Map[@http.CaseInsensitiveString, String] = Map([
      (@http.CaseInsensitiveString("Authorization"), "Bearer member-tok"),
    ])

    // 2) Empty term -> entries=[], isPaginated=false, cursor=null
    let (r_empty, b_empty) = @http.get(
      "\{base}/apps/client-hub/api/unified-search?term=",
      headers=member_h,
    )
    assert_eq(r_empty.code, 200)
    match @json.parse(b_empty.text()) {
      Object(m) => {
        assert_eq(m.get("isPaginated"), Some(Json::boolean(false)))
        assert_eq(m.get("cursor"), Some(Json::null()))
        match m.get("entries") {
          Some(Array(arr)) => assert_eq(arr.length(), 0)
          _ => assert_true(false)
        }
      }
      _ => assert_true(false)
    }

    // 3) Multi-entity search on seeded Yunfan ("云帆") hits project + milestone + deliverable + client_request
    let (r_hit, b_hit) = @http.get(
      "\{base}/apps/client-hub/api/unified-search?term=%E4%BA%91%E5%B8%86&limit=30",
      headers=member_h,
    )
    assert_eq(r_hit.code, 200)
    let entries = match @json.parse(b_hit.text()) {
      Object(m) =>
        match m.get("entries") {
          Some(Array(arr)) => arr
          _ => []
        }
      _ => []
    }
    assert_true(entries.length() >= 4)

    let valid_tones = ["success", "danger", "warning", "info", "muted"]
    let mut saw_prj = false
    let mut saw_ms = false
    let mut saw_del = false
    let mut saw_req = false
    for e in entries {
      match e {
        Object(em) => {
          let id = @client_hub_server.json_str(em, "id", "")
          let title = @client_hub_server.json_str(em, "title", "")
          assert_true(id != "" && title != "")
          if id.has_prefix("project_") {
            saw_prj = true
          } else if id.has_prefix("milestone_") {
            saw_ms = true
          } else if id.has_prefix("deliverable_") {
            saw_del = true
          } else if id.has_prefix("request_") {
            saw_req = true
          }
          match em.get("tags") {
            Some(Array(tags)) => {
              assert_true(tags.length() <= 3)
              for t in tags {
                match t {
                  Object(tm) => {
                    assert_true(@client_hub_server.json_str(tm, "name", "") != "")
                    assert_true(
                      valid_tones.contains(@client_hub_server.json_str(tm, "tone", "")),
                    )
                  }
                  _ => assert_true(false)
                }
              }
            }
            _ => assert_true(false)
          }
          match em.get("open") {
            Some(Object(om)) => {
              assert_eq(@client_hub_server.json_str(om, "key", ""), "home")
              match om.get("query") {
                Some(Object(qm)) => {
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
            _ => assert_true(false)
          }
        }
        _ => assert_true(false)
      }
    }
    assert_true(saw_prj)
    assert_true(saw_ms)
    assert_true(saw_del)
    assert_true(saw_req)

    // 4) Pagination + Accept-Language: en + fallback `q=`
    let en_h : Map[@http.CaseInsensitiveString, String] = Map([
      (@http.CaseInsensitiveString("Authorization"), "Bearer admin-tok"),
      (@http.CaseInsensitiveString("Accept-Language"), "en-US"),
    ])
    let (r_p1, b_p1) = @http.get(
      "\{base}/apps/client-hub/api/unified-search?q=%E4%BA%91%E5%B8%86&limit=2&cursor=0",
      headers=en_h,
    )
    assert_eq(r_p1.code, 200)
    match @json.parse(b_p1.text()) {
      Object(m) => {
        assert_eq(m.get("isPaginated"), Some(Json::boolean(true)))
        assert_eq(m.get("cursor"), Some(Json::string("2")))
        match m.get("entries") {
          Some(Array(arr)) => assert_eq(arr.length(), 2)
          _ => assert_true(false)
        }
      }
      _ => assert_true(false)
    }
  })
}
