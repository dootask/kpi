///|
/// Unit & HTTP integration tests for the Roster MoonBit Native backend.

///|
test "domain: tenure calculation, contract alert tiers, birthday & anniversary" {
  assert_true(@roster_server.today_iso_date() >= "2025-01-01")
  assert_eq(@roster_server.add_days_ymd("2026-12-29", 12), "2027-01-10")
  assert_eq(@roster_server.add_days_ymd("2026-12-29", -4), "2026-12-25")

  let t1 = @roster_server.calc_tenure("2022-06-15", "", "active", "2026-12-29")
  assert_eq(t1.years, 4)
  assert_eq(t1.months, 6)
  assert_eq(t1.label_zh, "4年6个月")
  assert_eq(t1.label_en, "4y 6m")

  // Resigned stops tenure at resign_date
  let t2 = @roster_server.calc_tenure(
    "2023-01-10",
    "2025-01-10",
    "resigned",
    "2026-12-29",
  )
  assert_eq(t2.years, 2)
  assert_eq(t2.months, 0)
  assert_eq(t2.label_zh, "2年")

  // Contract alert tiers
  let (d_exp, tier_exp) = @roster_server.calc_contract_alert(
    "2026-12-25",
    "fixed_term",
    "active",
    "2026-12-29",
  )
  assert_eq(d_exp, Some(-4))
  assert_eq(tier_exp, "expired")

  let (d_15, tier_15) = @roster_server.calc_contract_alert(
    "2027-01-10",
    "fixed_term",
    "active",
    "2026-12-29",
  )
  assert_eq(d_15, Some(12))
  assert_eq(tier_15, "urgent_15")

  let (d_30, tier_30) = @roster_server.calc_contract_alert(
    "2027-01-24",
    "fixed_term",
    "active",
    "2026-12-29",
  )
  assert_eq(d_30, Some(26))
  assert_eq(tier_30, "soon_30")

  let (d_60, tier_60) = @roster_server.calc_contract_alert(
    "2027-02-19",
    "fixed_term",
    "active",
    "2026-12-29",
  )
  assert_eq(d_60, Some(52))
  assert_eq(tier_60, "upcoming_60")

  let (d_open, tier_open) = @roster_server.calc_contract_alert(
    "2027-01-05",
    "open_ended",
    "active",
    "2026-12-29",
  )
  assert_eq(d_open, None)
  assert_eq(tier_open, "none")

  // Birthday & anniversary countdown across year boundary
  assert_eq(
    @roster_server.days_until_month_day("1993-01-01", "2026-12-29"),
    Some(3),
  )
  assert_eq(
    @roster_server.days_until_month_day("1993-12-29", "2026-12-29"),
    Some(0),
  )
  let (anniv_d, anniv_y) = @roster_server.calc_next_anniversary(
    "2022-01-03",
    "active",
    "2026-12-29",
  )
  assert_eq(anniv_d, Some(5))
  assert_eq(anniv_y, 5)
}

///|
test "domain: masking, salary formatting, certificate & celebration rendering" {
  assert_eq(
    @roster_server.mask_id_card("330106199006152418"),
    "3301**********2418",
  )
  assert_eq(@roster_server.mask_phone("13800138001"), "138****8001")
  assert_eq(@roster_server.format_salary_cny(29500.0), "29,500")
  assert_eq(@roster_server.format_salary_cny(31250.5), "31,250.50")

  let emp : @roster_server.EmployeeRecord = {
    id: "emp_1",
    userid: 10,
    employee_no: "EMP-001",
    name: "测试员工",
    english_name: "",
    avatar: "",
    gender: "male",
    phone: "13800138001",
    email: "t@example.com",
    department_id: 1,
    department_name: "研发中心",
    position: "高级工程师",
    job_level: "P7",
    manager_id: "",
    manager_userid: 0,
    manager_name: "",
    employment_type: "full_time",
    status: "active",
    hire_date: "2023-06-01",
    probation_end_date: "",
    regular_date: "",
    resign_date: "",
    contract_start_date: "",
    contract_end_date: "",
    contract_type: "fixed_term",
    contract_count: 1,
    birthday: "1995-05-05",
    education: "bachelor",
    school: "",
    major: "",
    id_card_type: "id_card",
    id_card_no: "310104199505051234",
    emergency_contact_name: "",
    emergency_contact_relation: "",
    emergency_contact_phone: "",
    work_location: "上海",
    monthly_salary: 25000.0,
    custom_fields_json: "{}",
    notes: "",
    created_by: 1,
    created_at: "",
    updated_at: "",
  }
  let rendered = @roster_server.render_certificate_text(
    "{{company_name}}|{{name}}|{{employee_no}}|{{id_card}}|{{monthly_salary}}|{{annual_salary}}|{{issue_date}}",
    emp,
    company_name="星云科技有限公司",
    issue_date="2026-12-29",
    mask_id=true,
  )
  assert_eq(
    rendered,
    "星云科技有限公司|测试员工|EMP-001|3101**********1234|25,000|300,000|2026年12月29日",
  )

  let msg = @roster_server.render_celebration_message(
    "祝 {department} 的 {name} 入职 {years} 周年快乐！",
    emp,
    years=3,
  )
  assert_eq(msg, "祝 研发中心 的 测试员工 入职 3 周年快乐！")
}

///|
fn make_test_app(
  db_path : String,
  uploads_dir : String,
  skip_seed~ : Bool = false,
) -> @roster_server.AppState raise @plugin_kit.ApiFail {
  let cfg : @roster_server.AppConfig = {
    db_path,
    uploads_dir,
    static_dir: uploads_dir,
    dootask_server: "http://127.0.0.1:9",
    app_id: "roster",
    app_secret: "",
    admin_user_ids: [1],
    default_company_name: "星云科技有限公司",
    skip_seed,
    version: "0.1.0",
    dev_bypass_auth: false,
  }
  let app = @roster_server.AppState::init(cfg)
  app.set_auth_hook(
    Some(tok => {
      if tok == "admin-token" {
        Some({
          userid: 1,
          nickname: "HR管理员",
          email: "hr@example.com",
          avatar: "",
          is_admin: true,
          token: tok,
        })
      } else if tok == "staff-token" {
        Some({
          userid: 202,
          nickname: "普通员工",
          email: "staff@example.com",
          avatar: "",
          is_admin: false,
          token: tok,
        })
      } else {
        None
      }
    }),
  )
  app
}

///|
async test "http: full roster lifecycle, role masking, org sync, movements, certs, alerts & upload guard" {
  let tmp_dir = "/tmp/roster_test_" + @plugin_kit.random_hex(6)
  let uploads_dir = "\{tmp_dir}/uploads"
  @fs.mkdir(uploads_dir, permission=0o755, recursive=true, allow_exist=true)
  let db_path = "\{tmp_dir}/roster.db"
  let app = make_test_app(db_path, uploads_dir, skip_seed=false)
  defer {
    app.close()
    @fs.rmdir(tmp_dir, recursive=true) catch { _ => () }
  }

  let notified : Array[(Int32, String)] = []
  app.set_notify_hook(
    Some((target, text) => {
      notified.push((target, text))
      true
    }),
  )
  app.set_org_sync_hook(
    Some(_tok => {
      let depts : Array[@plugin_kit.DepartmentInfo] = [
        {
          id: 10,
          name: "平台研发部",
          parent_id: 0,
          owner_userid: 1,
          level: 1,
          member_count: 2,
          total_count: 2,
        },
      ]
      let users : Array[@plugin_kit.UserSearchItem] = [
        {
          userid: 202,
          nickname: "普通员工",
          email: "staff@example.com",
          userimg: "",
          profession: "测试工程师",
          department: [10],
          department_name: "平台研发部",
          bot: false,
        },
      ]
      (depts, users)
    }),
  )

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  let port = srv.addr.port()
  let base = "http://127.0.0.1:\{port}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))

    // 1. Health endpoint works without auth
    let (h_res, h_body) = @http.get("\{base}/api/health")
    assert_eq(h_res.code, 200)
    assert_true(h_body.text().contains("\"service\":\"roster\""))

    // 2. Unauthenticated request returns 401
    let (unauth_res, _) = @http.get("\{base}/api/employees")
    assert_eq(unauth_res.code, 401)

    let admin_hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    admin_hdrs["Authorization"] = "Bearer admin-token"
    let staff_hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    staff_hdrs["Authorization"] = "Bearer staff-token"

    // 3. Seeded 8 employees & 3 templates visible to HR admin
    let (list_res, list_body) = @http.get(
      "\{base}/api/employees",
      headers=admin_hdrs,
    )
    assert_eq(list_res.code, 200)
    let list_json = @json.parse(list_body.text())
    guard list_json is Object(lm) else { fail("expected object") }
    assert_eq(@roster_server.json_int(lm, "total", 0), 8)

    // 4. Org sync creates linked employee for userid 202
    let (sync_res, sync_body) = @http.post(
      "\{base}/api/org/sync",
      "{}",
      headers=admin_hdrs,
    )
    assert_eq(sync_res.code, 200)
    let sync_json = @json.parse(sync_body.text())
    guard sync_json is Object(sm) else { fail("expected object") }
    assert_eq(@roster_server.json_int(sm, "created", 0), 1)

    // Update staff employee with sensitive ID card & salary
    let synced_emp = app.store.get_employee_by_userid(202).unwrap()
    let upd_payload = "{\"idCardNo\":\"310101199608081234\",\"monthlySalary\":18000,\"phone\":\"13912345678\",\"birthday\":\"\{@roster_server.today_iso_date()}\"}"
    let (upd_res, _) = @http.put(
      "\{base}/api/employees/\{synced_emp.id}",
      upd_payload,
      headers=admin_hdrs,
    )
    assert_eq(upd_res.code, 200)

    // 5. Regular employee can only see their own masked profile (cannot see other 8 employees)
    let (staff_list_res, staff_list_body) = @http.get(
      "\{base}/api/employees",
      headers=staff_hdrs,
    )
    assert_eq(staff_list_res.code, 200)
    let staff_json = @json.parse(staff_list_body.text())
    guard staff_json is Object(st_m) else { fail("expected object") }
    assert_eq(@roster_server.json_int(st_m, "total", 0), 1)
    assert_true(staff_list_body.text().contains("3101**********1234"))
    assert_false(staff_list_body.text().contains("310101199608081234"))

    // Regular employee cannot view another employee
    let (forb_res, _) = @http.get(
      "\{base}/api/employees/emp_seed_01",
      headers=staff_hdrs,
    )
    assert_eq(forb_res.code, 403)

    // 6. Create movement -> automatically syncs employee department & position & level
    let mov_payload = "{\"employeeId\":\"\{synced_emp.id}\",\"movementType\":\"promotion\",\"effectiveDate\":\"2026-12-29\",\"afterDepartment\":\"质量保障部\",\"afterPosition\":\"高级测试工程师\",\"afterLevel\":\"P7\",\"afterSalary\":21000,\"reason\":\"年度晋升\"}"
    let (mov_res, mov_body) = @http.post(
      "\{base}/api/movements",
      mov_payload,
      headers=admin_hdrs,
    )
    assert_eq(mov_res.code, 201)
    assert_true(mov_body.text().contains("质量保障部"))
    let after_emp = app.store.get_employee(synced_emp.id).unwrap()
    assert_eq(after_emp.department_name, "质量保障部")
    assert_eq(after_emp.position, "高级测试工程师")
    assert_eq(after_emp.job_level, "P7")

    // 7. Quick contract renewal increments contract_count and logs movement
    let renew_payload = "{\"contractStartDate\":\"2027-01-01\",\"contractEndDate\":\"2030-01-01\",\"contractType\":\"fixed_term\"}"
    let (renew_res, _) = @http.post(
      "\{base}/api/employees/emp_seed_02/renew-contract",
      renew_payload,
      headers=admin_hdrs,
    )
    assert_eq(renew_res.code, 200)
    let renewed = app.store.get_employee("emp_seed_02").unwrap()
    assert_eq(renewed.contract_end_date, "2030-01-01")
    assert_eq(renewed.contract_count, 2)

    // 8. Certificate preview & issuance
    let issue_payload = "{\"templateId\":\"tpl_employment\",\"employeeId\":\"emp_seed_01\",\"purpose\":\"办理出国签证\",\"maskIdCard\":true}"
    let (cert_res, cert_body) = @http.post(
      "\{base}/api/certificates/issue",
      issue_payload,
      headers=admin_hdrs,
    )
    assert_eq(cert_res.code, 201)
    assert_true(cert_body.text().contains("办理出国签证"))
    assert_true(cert_body.text().contains("3301**********2418"))

    // 9. Celebrations config + alert scan dedup
    let cfg_payload = "{\"groupDialogId\":888,\"groupName\":\"全员祝福群\",\"birthdayEnabled\":true,\"anniversaryEnabled\":true,\"contractAlertEnabled\":true,\"contractAlertDays\":[60,30,15],\"contractAlertRecipients\":[1]}"
    let (cfg_res, _) = @http.put(
      "\{base}/api/celebrations/config",
      cfg_payload,
      headers=admin_hdrs,
    )
    assert_eq(cfg_res.code, 200)

    let (scan1_res, scan1_body) = @http.post(
      "\{base}/api/alerts/scan",
      "{}",
      headers=admin_hdrs,
    )
    assert_eq(scan1_res.code, 200)
    let s1 = @json.parse(scan1_body.text())
    guard s1 is Object(s1m) else { fail("expected object") }
    assert_true(@roster_server.json_int(s1m, "contractAlerts", 0) >= 2)
    assert_eq(@roster_server.json_int(s1m, "birthdayGreetings", 0), 1)
    assert_true(notified.length() >= 3)

    // Second scan on same day deduplicates cleanly
    let (scan2_res, scan2_body) = @http.post(
      "\{base}/api/alerts/scan",
      "{}",
      headers=admin_hdrs,
    )
    assert_eq(scan2_res.code, 200)
    let s2 = @json.parse(scan2_body.text())
    guard s2 is Object(s2m) else { fail("expected object") }
    assert_eq(@roster_server.json_int(s2m, "contractAlerts", 0), 0)
    assert_eq(@roster_server.json_int(s2m, "birthdayGreetings", 0), 0)

    // 10. Upload guard rejects malicious SVG and accepts valid PNG + short-link download
    let boundary = "----RosterTestBoundary"
    let svg_body = "--\{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"evil.svg\"\r\nContent-Type: image/svg+xml\r\n\r\n<svg onload=alert(1)></svg>\r\n--\{boundary}--\r\n"
    let mp_hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    mp_hdrs["Authorization"] = "Bearer admin-token"
    mp_hdrs["Content-Type"] = "multipart/form-data; boundary=\{boundary}"
    let (svg_res, _) = @http.post(
      "\{base}/api/employees/emp_seed_01/attachments",
      svg_body,
      headers=mp_hdrs,
    )
    assert_eq(svg_res.code, 400)

    // Valid PNG magic header
    let png_prefix = @utf8.encode(
      "--\{boundary}\r\nContent-Disposition: form-data; name=\"category\"\r\n\r\nid_photo\r\n--\{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"avatar.png\"\r\nContent-Type: image/png\r\n\r\n",
    )
    let png_bytes = Bytes::from_array([
      b'\x89', b'\x50', b'\x4E', b'\x47', b'\x0D', b'\x0A', b'\x1A', b'\x0A',
      b'\x00', b'\x00', b'\x00', b'\x0D', b'\x49', b'\x48', b'\x44', b'\x52',
    ])
    let png_suffix = @utf8.encode("\r\n--\{boundary}--\r\n")
    let combined : Array[Byte] = []
    for b in png_prefix {
      combined.push(b)
    }
    for b in png_bytes {
      combined.push(b)
    }
    for b in png_suffix {
      combined.push(b)
    }
    let (png_res, png_body) = @http.post(
      "\{base}/api/employees/emp_seed_01/attachments",
      Bytes::from_array(combined),
      headers=mp_hdrs,
    )
    assert_eq(png_res.code, 201)
    let png_json = @json.parse(png_body.text())
    guard png_json is Object(pm) && pm.get("attachment") is Some(Object(am)) else {
      fail("expected attachment object")
    }
    let att_id = @roster_server.json_str(am, "id", "")
    assert_true(att_id != "")

    // Sign & download attachment via short link
    let (sign_res, sign_body) = @http.post(
      "\{base}/api/attachments/\{att_id}/sign",
      "{\"inline\":true}",
      headers=admin_hdrs,
    )
    assert_eq(sign_res.code, 200)
    let sign_json = @json.parse(sign_body.text())
    guard sign_json is Object(sgm) else { fail("expected object") }
    let dl_token = @roster_server.json_str(sgm, "token", "")
    let (dl_res, dl_body) = @http.get("\{base}/api/downloads/\{dl_token}")
    assert_eq(dl_res.code, 200)
    assert_eq(dl_body.binary().length(), 16)

    // 11. CSV export works and produces valid short link
    let (exp_res, exp_body) = @http.post(
      "\{base}/api/exports",
      "{\"scope\":\"movements\"}",
      headers=admin_hdrs,
    )
    assert_eq(exp_res.code, 200)
    assert_true(exp_body.text().contains("\"format\":\"csv\""))

    // 12. Static asset serving: real JS asset returns JS MIME, missing /assets/* returns 404
    @fs.mkdir("\{uploads_dir}/assets", permission=0o755, recursive=true, allow_exist=true)
    @fs.write_file("\{uploads_dir}/index.html", @utf8.encode("<html>roster</html>"))
    @fs.write_file("\{uploads_dir}/assets/app.js", @utf8.encode("console.log('ok');"))
    let (js_res, js_body) = @http.get("\{base}/assets/app.js")
    assert_eq(js_res.code, 200)
    assert_true(js_body.text().contains("console.log"))
    let (miss_res, _) = @http.get("\{base}/assets/missing.js")
    assert_eq(miss_res.code, 404)

    srv.close()
  })
}

///|
test "domain: probation alert, credential alert, import normalizers & org tree" {
  // Probation alert tiers
  assert_eq(
    @roster_server.calc_probation_alert("2026-12-27", "", "probation", "2026-12-29"),
    (Some(-2), "overdue"),
  )
  assert_eq(
    @roster_server.calc_probation_alert("2027-01-03", "", "probation", "2026-12-29"),
    (Some(5), "urgent_7"),
  )
  assert_eq(
    @roster_server.calc_probation_alert("2027-01-12", "", "probation", "2026-12-29"),
    (Some(14), "soon_15"),
  )
  assert_eq(
    @roster_server.calc_probation_alert("2027-01-25", "", "probation", "2026-12-29"),
    (Some(27), "upcoming_30"),
  )
  assert_eq(
    @roster_server.calc_probation_alert("2027-01-03", "", "active", "2026-12-29"),
    (None, "none"),
  )

  // Credential alert tiers
  assert_eq(
    @roster_server.calc_credential_alert("2026-12-26", "2026-12-29"),
    (Some(-3), "expired"),
  )
  assert_eq(
    @roster_server.calc_credential_alert("2027-01-07", "2026-12-29"),
    (Some(9), "urgent_15"),
  )
  assert_eq(
    @roster_server.calc_credential_alert("2027-01-20", "2026-12-29"),
    (Some(22), "soon_30"),
  )
  assert_eq(
    @roster_server.calc_credential_alert("2027-02-10", "2026-12-29"),
    (Some(43), "upcoming_60"),
  )

  // Import normalizers
  assert_eq(@roster_server.normalize_import_status("试用期"), "probation")
  assert_eq(@roster_server.normalize_import_status("正式在职"), "active")
  assert_eq(@roster_server.normalize_import_employment_type("实习生"), "intern")
  assert_eq(@roster_server.normalize_import_education("硕士"), "master")
  assert_eq(@roster_server.normalize_import_gender("女"), "female")
}

///|
async test "http: v2 batch import, self-service review, org tree, probation regularize, credentials & custom fields" {
  let tmp_dir = "/tmp/roster_v2_test_" + @plugin_kit.random_hex(6)
  let uploads_dir = "\{tmp_dir}/uploads"
  @fs.mkdir(uploads_dir, permission=0o755, recursive=true, allow_exist=true)
  let db_path = "\{tmp_dir}/roster.db"
  let app = make_test_app(db_path, uploads_dir, skip_seed=false)
  defer {
    app.close()
    @fs.rmdir(tmp_dir, recursive=true) catch { _ => () }
  }

  let notified : Array[(Int32, String)] = []
  app.set_notify_hook(
    Some((target, text) => {
      notified.push((target, text))
      true
    }),
  )

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  let port = srv.addr.port()
  let base = "http://127.0.0.1:\{port}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))

    let admin_hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    admin_hdrs["Authorization"] = "Bearer admin-token"
    let staff_hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    staff_hdrs["Authorization"] = "Bearer staff-token"

    // 1. Custom field definitions: seeded 3 + create new + CSV export includes custom columns
    let (cf_list_res, cf_list_body) = @http.get(
      "\{base}/api/custom-fields",
      headers=admin_hdrs,
    )
    assert_eq(cf_list_res.code, 200)
    assert_true(cf_list_body.text().contains("tshirt_size"))

    let (cf_new_res, cf_new_body) = @http.post(
      "\{base}/api/custom-fields",
      "{\"label\":\"工位号\",\"fieldKey\":\"seat_no\",\"fieldType\":\"text\"}",
      headers=admin_hdrs,
    )
    assert_eq(cf_new_res.code, 201)
    assert_true(cf_new_body.text().contains("seat_no"))

    // 2. Batch import: skip mode (1 new, 1 skipped duplicate by employeeNo, 1 failed missing name)
    let import_skip_payload = "{\"conflictStrategy\":\"skip\",\"rows\":[{\"rowNumber\":2,\"employeeNo\":\"EMP-2026-501\",\"name\":\"林晓峰\",\"departmentName\":\"研发中心\",\"position\":\"全栈工程师\",\"status\":\"试用期\",\"employmentType\":\"全职\",\"phone\":\"13700137501\",\"managerName\":\"林致远\",\"customFields\":{\"tshirt_size\":\"M\",\"seat_no\":\"A12-08\"}},{\"rowNumber\":3,\"employeeNo\":\"EMP-2022-001\",\"name\":\"林致远\",\"departmentName\":\"研发中心\"},{\"rowNumber\":4,\"employeeNo\":\"EMP-BAD\",\"name\":\"\"}]}"
    let (imp1_res, imp1_body) = @http.post(
      "\{base}/api/employees/import",
      import_skip_payload,
      headers=admin_hdrs,
    )
    assert_eq(imp1_res.code, 200)
    let imp1_json = @json.parse(imp1_body.text())
    guard imp1_json is Object(im1) else { fail("expected object") }
    assert_eq(@roster_server.json_int(im1, "created", 0), 1)
    assert_eq(@roster_server.json_int(im1, "skipped", 0), 1)
    assert_eq(@roster_server.json_int(im1, "failed", 0), 1)

    // Verify imported employee has resolved manager_id and custom field
    let imported = app.store.get_employee_by_no("EMP-2026-501").unwrap()
    assert_eq(imported.manager_id, "emp_seed_01")
    assert_true(imported.custom_fields_json.contains("A12-08"))

    // 3. Batch import: overwrite mode updates existing employee + merges custom fields
    let import_ov_payload = "{\"conflictStrategy\":\"overwrite\",\"rows\":[{\"rowNumber\":2,\"employeeNo\":\"EMP-2026-501\",\"position\":\"高级全栈工程师\",\"customFields\":{\"bank_name\":\"招商银行\"}}]}"
    let (imp2_res, imp2_body) = @http.post(
      "\{base}/api/employees/import",
      import_ov_payload,
      headers=admin_hdrs,
    )
    assert_eq(imp2_res.code, 200)
    let imp2_json = @json.parse(imp2_body.text())
    guard imp2_json is Object(im2) else { fail("expected object") }
    assert_eq(@roster_server.json_int(im2, "updated", 0), 1)
    let after_ov = app.store.get_employee_by_no("EMP-2026-501").unwrap()
    assert_eq(after_ov.position, "高级全栈工程师")
    assert_true(after_ov.custom_fields_json.contains("A12-08"))
    assert_true(after_ov.custom_fields_json.contains("招商银行"))

    // 4. Org tree & Workforce analytics
    let (tree_res, tree_body) = @http.get(
      "\{base}/api/org/tree",
      headers=admin_hdrs,
    )
    assert_eq(tree_res.code, 200)
    assert_true(tree_body.text().contains("\"reportingTree\""))
    assert_true(tree_body.text().contains("\"departmentTree\""))
    assert_true(tree_body.text().contains("\"tenureBreakdown\""))
    assert_true(tree_body.text().contains("\"educationBreakdown\""))

    // 5. Link staff user (userid=202) to imported employee and submit self-service change request
    let (link_res, _) = @http.put(
      "\{base}/api/employees/\{imported.id}",
      "{\"userid\":202}",
      headers=admin_hdrs,
    )
    assert_eq(link_res.code, 200)

    let (pcr_create_res, pcr_create_body) = @http.post(
      "\{base}/api/profile-change-requests",
      "{\"changes\":{\"workLocation\":\"上海总部 · B座9F\",\"emergencyContactName\":\"林父\",\"cf:tshirt_size\":\"XL\"},\"reason\":\"更换工位并更新紧急联系人\"}",
      headers=staff_hdrs,
    )
    assert_eq(pcr_create_res.code, 201)
    let pcr_json = @json.parse(pcr_create_body.text())
    guard pcr_json is Object(pm) && pm.get("request") is Some(Object(rm)) else {
      fail("expected request object")
    }
    let pcr_id = @roster_server.json_str(rm, "id", "")
    assert_true(pcr_id != "")

    // HR approves -> writes back workLocation, emergencyContactName, and custom field tshirt_size
    let (approve_res, _) = @http.post(
      "\{base}/api/profile-change-requests/\{pcr_id}/review",
      "{\"action\":\"approve\",\"reviewNote\":\"核实无误，已同步\"}",
      headers=admin_hdrs,
    )
    assert_eq(approve_res.code, 200)
    let emp_after_approve = app.store.get_employee(imported.id).unwrap()
    assert_eq(emp_after_approve.work_location, "上海总部 · B座9F")
    assert_eq(emp_after_approve.emergency_contact_name, "林父")
    assert_true(emp_after_approve.custom_fields_json.contains("\"tshirt_size\":\"XL\""))

    // Reject a seeded pending request -> does NOT modify employee
    let (rej_res, rej_body) = @http.post(
      "\{base}/api/profile-change-requests/pcr_seed_01/review",
      "{\"action\":\"reject\",\"reviewNote\":\"请补充新居住地址证明\"}",
      headers=admin_hdrs,
    )
    assert_eq(rej_res.code, 200)
    assert_true(rej_body.text().contains("\"status\":\"rejected\""))

    // 6. Probation regularization one-click
    let (reg_res, reg_body) = @http.post(
      "\{base}/api/employees/emp_seed_05/regularize",
      "{\"reason\":\"试用期评估优秀，提前转正\"}",
      headers=admin_hdrs,
    )
    assert_eq(reg_res.code, 200)
    assert_true(reg_body.text().contains("\"movementType\":\"regularization\""))
    let reg_emp = app.store.get_employee("emp_seed_05").unwrap()
    assert_eq(reg_emp.status, "active")
    assert_eq(reg_emp.employment_type, "full_time")

    // 7. Credentials CRUD & expiry alerts
    let exp_soon = @roster_server.add_days_ymd(@roster_server.today_iso_date(), 8)
    let (cred_res, cred_body) = @http.post(
      "\{base}/api/employees/emp_seed_01/credentials",
      "{\"credentialType\":\"health_cert\",\"credentialName\":\"年度健康证\",\"credentialNo\":\"HC-999\",\"expiryDate\":\"\{exp_soon}\"}",
      headers=admin_hdrs,
    )
    assert_eq(cred_res.code, 201)
    assert_true(cred_body.text().contains("\"alertTier\":\"urgent_15\""))

    let (celeb_res, celeb_body) = @http.get(
      "\{base}/api/celebrations/config",
      headers=admin_hdrs,
    )
    assert_eq(celeb_res.code, 200)
    assert_true(celeb_body.text().contains("\"probationAlerts\""))
    assert_true(celeb_body.text().contains("\"expiringCredentials\""))

    // 8. Alert scan triggers probation + credential alerts
    let (scan_res, scan_body) = @http.post(
      "\{base}/api/alerts/scan",
      "{}",
      headers=admin_hdrs,
    )
    assert_eq(scan_res.code, 200)
    let scan_json = @json.parse(scan_body.text())
    guard scan_json is Object(sm) else { fail("expected object") }
    assert_true(@roster_server.json_int(sm, "probationAlerts", 0) >= 1)
    assert_true(@roster_server.json_int(sm, "credentialAlerts", 0) >= 1)

    // 9. Employees CSV export includes custom field columns
    let (exp_res, exp_body) = @http.post(
      "\{base}/api/exports",
      "{\"scope\":\"employees\"}",
      headers=admin_hdrs,
    )
    assert_eq(exp_res.code, 200)
    let exp_json = @json.parse(exp_body.text())
    guard exp_json is Object(em) else { fail("expected object") }
    let dl_url = @roster_server.json_str(em, "url", "")
    let tok = dl_url.split("/").last().unwrap().to_owned()
    let (csv_res, csv_body) = @http.get("\{base}/api/downloads/\{tok}")
    assert_eq(csv_res.code, 200)
    assert_true(csv_body.text().contains("T恤尺码"))
    assert_true(csv_body.text().contains("工位号"))

    srv.close()
  })
}

///|
async test "db: smooth idempotent migration from legacy v0.1.0 schema preserves data & backfills v2" {
  let tmp_dir = "/tmp/roster_mig_test_" + @plugin_kit.random_hex(6)
  @fs.mkdir(tmp_dir, permission=0o755, recursive=true, allow_exist=true)
  let db_path = "\{tmp_dir}/legacy.db"
  defer {
    @fs.rmdir(tmp_dir, recursive=true) catch { _ => () }
  }

  // Create a legacy v0.1.0 SQLite database WITHOUT manager_id, probation_end_date, custom_fields_json or new tables
  let conn = @sqlite3.Connection::open(db_path)
  let legacy_sql =
    #|CREATE TABLE employees (
    #|  id TEXT PRIMARY KEY,
    #|  userid INTEGER NOT NULL DEFAULT 0,
    #|  employee_no TEXT NOT NULL DEFAULT '',
    #|  name TEXT NOT NULL,
    #|  english_name TEXT NOT NULL DEFAULT '',
    #|  avatar TEXT NOT NULL DEFAULT '',
    #|  gender TEXT NOT NULL DEFAULT 'unknown',
    #|  phone TEXT NOT NULL DEFAULT '',
    #|  email TEXT NOT NULL DEFAULT '',
    #|  department_id INTEGER NOT NULL DEFAULT 0,
    #|  department_name TEXT NOT NULL DEFAULT '',
    #|  position TEXT NOT NULL DEFAULT '',
    #|  job_level TEXT NOT NULL DEFAULT '',
    #|  manager_userid INTEGER NOT NULL DEFAULT 0,
    #|  manager_name TEXT NOT NULL DEFAULT '',
    #|  employment_type TEXT NOT NULL DEFAULT 'full_time',
    #|  status TEXT NOT NULL DEFAULT 'active',
    #|  hire_date TEXT NOT NULL DEFAULT '',
    #|  regular_date TEXT NOT NULL DEFAULT '',
    #|  resign_date TEXT NOT NULL DEFAULT '',
    #|  contract_start_date TEXT NOT NULL DEFAULT '',
    #|  contract_end_date TEXT NOT NULL DEFAULT '',
    #|  contract_type TEXT NOT NULL DEFAULT 'fixed_term',
    #|  contract_count INTEGER NOT NULL DEFAULT 1,
    #|  birthday TEXT NOT NULL DEFAULT '',
    #|  education TEXT NOT NULL DEFAULT '',
    #|  school TEXT NOT NULL DEFAULT '',
    #|  major TEXT NOT NULL DEFAULT '',
    #|  id_card_type TEXT NOT NULL DEFAULT 'id_card',
    #|  id_card_no TEXT NOT NULL DEFAULT '',
    #|  emergency_contact_name TEXT NOT NULL DEFAULT '',
    #|  emergency_contact_relation TEXT NOT NULL DEFAULT '',
    #|  emergency_contact_phone TEXT NOT NULL DEFAULT '',
    #|  work_location TEXT NOT NULL DEFAULT '',
    #|  monthly_salary REAL NOT NULL DEFAULT 0,
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|INSERT INTO employees (id, employee_no, name, department_name, position, status, hire_date, created_at, updated_at)
    #|VALUES ('legacy_01', 'EMP-OLD-001', '老员工甲', '研发中心', '技术总监', 'active', '2021-03-01', '2025-01-01T00:00:00Z', '2025-01-01T00:00:00Z');
    #|INSERT INTO employees (id, employee_no, name, department_name, position, manager_name, status, hire_date, created_at, updated_at)
    #|VALUES ('legacy_02', 'EMP-OLD-002', '老员工乙', '研发中心', '工程师', '老员工甲', 'probation', '2026-10-15', '2025-01-01T00:00:00Z', '2025-01-01T00:00:00Z');
  let mut rem : StringView = legacy_sql[:]
  while true {
    match conn.prepare_next(rem) {
      None => break
      Some((st, rest)) => {
        while st.step() { () }
        st.finalize()
        rem = rest
      }
    }
  }
  conn.close()

  // Open via Store::open -> should migrate seamlessly, preserve legacy_01 & legacy_02, and backfill v2 features
  let store = @roster_server.Store::open(db_path, skip_seed=false)
  defer store.close()

  let emps = store.list_employees()
  assert_eq(emps.length(), 2)
  let e1 = store.get_employee("legacy_01").unwrap()
  let e2 = store.get_employee("legacy_02").unwrap()
  assert_eq(e1.name, "老员工甲")
  assert_eq(e2.manager_id, "legacy_01")
  assert_true(e2.probation_end_date != "")
  assert_true(store.list_custom_fields().length() >= 3)
  assert_true(store.list_credentials().length() >= 1)
  assert_true(store.list_profile_change_requests().length() >= 1)
}

///|
test "org_sync: multi-format department parsing, tree flattening, leaf & owner resolution" {
  // 1. Parse flat DFS contacts/departments + nested children/sub + embedded members
  let dept_payload_str =
    #|{
    #|  "total": 70,
    #|  "no_department_count": 31,
    #|  "departments": [
    #|    {"id": 23, "name": "研发部", "parent_id": 0, "owner_userid": 164, "level": 0, "member_count": 19, "total_count": 20},
    #|    {"id": 5, "name": "开发", "parent_id": 23, "owner_userid": 164, "level": 1, "member_count": 14, "total_count": 14,
    #|     "children": [
    #|       {"id": 6, "name": "前端组", "parent_id": 5, "owner_userid": 164, "level": 2, "members": [10, {"userid": 78}]}
    #|     ],
    #|     "sub": [
    #|       {"id": 7, "name": "后端组", "parent_id": 5, "owner_userid": 164, "level": 2, "userids": [30]}
    #|     ]
    #|    },
    #|    {"id": 8, "name": "运维部", "parent_id": 0, "owner_userid": 230, "level": 0, "member_count": 4, "total_count": 4},
    #|    {"id": 342, "name": "总经办", "parent_id": 0, "owner_userid": 3, "level": 0, "member_count": 3, "total_count": 3},
    #|    {"id": 1, "name": "人力行政部", "parent_id": 342, "owner_userid": 280, "level": 1, "member_count": 2, "total_count": 2}
    #|  ]
    #|}
  let (depts, tree_user_depts) = @roster_server.parse_departments_payload(
    @json.parse(dept_payload_str),
  )
  assert_eq(depts.length(), 7)
  assert_eq(tree_user_depts.get(10).unwrap(), [6])
  assert_eq(tree_user_depts.get(78).unwrap(), [6])
  assert_eq(tree_user_depts.get(30).unwrap(), [7])

  let dept_by_id : Map[Int32, @plugin_kit.DepartmentInfo] = Map([])
  for d in depts {
    dept_by_id[d.id] = d
  }

  // 2. Parse users/search page with all real DooTask department formats
  let search_payload_str =
    #|{
    #|  "current_page": 1,
    #|  "last_page": 2,
    #|  "data": [
    #|    {
    #|      "userid": 10,
    #|      "nickname": "何翔",
    #|      "email": "hx@example.com",
    #|      "profession": "前端开发工程师",
    #|      "department": [5, 6, 23],
    #|      "department_info": [
    #|        {"id": 5, "name": "开发", "parent_id": 23, "owner_userid": 164},
    #|        {"id": 6, "name": "前端组", "parent_id": 5, "owner_userid": 164},
    #|        {"id": 23, "name": "研发部", "parent_id": 0, "owner_userid": 164}
    #|      ]
    #|    },
    #|    {
    #|      "userid": 11,
    #|      "nickname": "逗号格式",
    #|      "email": "csv@example.com",
    #|      "profession": "null",
    #|      "department": ",5,7,23,"
    #|    },
    #|    {
    #|      "userid": 12,
    #|      "nickname": "单整型格式",
    #|      "email": "int@example.com",
    #|      "profession": "",
    #|      "department": 8
    #|    },
    #|    {
    #|      "userid": 13,
    #|      "nickname": "对象数组格式",
    #|      "email": "obj@example.com",
    #|      "department": [{"id": 99, "name": "战略创新部", "parent_id": 0, "owner_userid": 3}]
    #|    },
    #|    {
    #|      "userid": 14,
    #|      "nickname": "仅名称兜底",
    #|      "email": "nameonly@example.com",
    #|      "department": [],
    #|      "department_name": "财务部 (M), 总经办"
    #|    }
    #|  ]
    #|}
  let (users, discovered, last_page) = @roster_server.parse_users_search_page(
    @json.parse(search_payload_str),
  )
  assert_eq(last_page, 2)
  assert_eq(users.length(), 5)
  assert_eq(users[0].department, [5, 6, 23])
  assert_eq(users[1].department, [5, 7, 23])
  assert_eq(users[1].profession, "") // "null" sanitized
  assert_eq(users[2].department, [8])
  assert_eq(users[3].department, [99])
  assert_true(discovered.contains(99))
  assert_eq(discovered.get(99).unwrap().name, "战略创新部")

  // Merge discovered depts
  for did, dinfo in discovered {
    if !dept_by_id.contains(did) {
      dept_by_id[did] = dinfo
    }
  }

  // 3. Leaf vs Owner department resolution
  // Regular member [5:开发(L1), 6:前端组(L2), 23:研发部(L0)] -> deepest leaf 6:前端组
  assert_eq(
    @roster_server.resolve_primary_department(10, [5, 6, 23], "", dept_by_id),
    (6, "前端组"),
  )
  // Dept owner 164 (易洋平) in [5, 6, 7, 23] -> highest owned 23:研发部
  assert_eq(
    @roster_server.resolve_primary_department(164, [5, 6, 7, 23], "", dept_by_id),
    (23, "研发部"),
  )
  // Cross-dept owner 230 (陆军) in [5:开发, 8:运维部(owner), 23:研发部] -> owned 8:运维部
  assert_eq(
    @roster_server.resolve_primary_department(230, [5, 8, 23], "", dept_by_id),
    (8, "运维部"),
  )
  // Discovered dept from object array -> 99:战略创新部
  assert_eq(
    @roster_server.resolve_primary_department(13, [99], "", dept_by_id),
    (99, "战略创新部"),
  )
  // Fallback department_name with (M) stripped -> 财务部
  assert_eq(
    @roster_server.resolve_primary_department(14, [], "财务部 (M), 总经办", dept_by_id),
    (0, "财务部"),
  )

  // 4. Manager resolution via department owner & parent chain
  // 前端组 member 10 -> owner 164
  assert_eq(
    @roster_server.resolve_department_manager_userid(10, 6, dept_by_id),
    164,
  )
  // 人力行政部 owner 280 -> parent 总经办 owner 3
  assert_eq(
    @roster_server.resolve_department_manager_userid(280, 1, dept_by_id),
    3,
  )
  // Top-level owner 3 -> no manager above (0)
  assert_eq(
    @roster_server.resolve_department_manager_userid(3, 342, dept_by_id),
    0,
  )

  // 5. Internal origin avatar normalization (`https://nginx/...` and `http://nginx/...`)
  assert_eq(
    @roster_server.normalize_avatar(
      "https://nginx/uploads/user/picture/3/avatar.jpg",
      dootask_server="http://nginx",
    ),
    "/uploads/user/picture/3/avatar.jpg",
  )
  assert_eq(
    @roster_server.normalize_avatar(
      "http://nginx/avatar/test.png",
      dootask_server="http://nginx",
    ),
    "/avatar/test.png",
  )
}

///|
async test "http: org sync backfills empty/placeholder departments, links unlinked email & syncs reporting tree" {
  let tmp_dir = "/tmp/roster_sync_test_" + @plugin_kit.random_hex(6)
  let uploads_dir = "\{tmp_dir}/uploads"
  @fs.mkdir(uploads_dir, permission=0o755, recursive=true, allow_exist=true)
  let db_path = "\{tmp_dir}/roster.db"
  let app = make_test_app(db_path, uploads_dir, skip_seed=true)
  defer {
    app.close()
    @fs.rmdir(tmp_dir, recursive=true) catch { _ => () }
  }

  let now = @plugin_kit.now_iso()
  // Pre-insert an employee with placeholder "未分配部门" and "null" position,
  // plus an unlinked employee (userid=0) matching by email.
  app.store.insert_employee({
    id: "emp_existing_empty",
    userid: 10,
    employee_no: "EMP-2026-001",
    name: "何翔",
    english_name: "",
    avatar: "",
    gender: "unknown",
    phone: "13800000010",
    email: "hexiang@example.com",
    department_id: 0,
    department_name: "未分配部门",
    position: "null",
    job_level: "P6",
    manager_id: "",
    manager_userid: 0,
    manager_name: "",
    employment_type: "full_time",
    status: "active",
    hire_date: "2024-01-01",
    probation_end_date: "",
    regular_date: "",
    resign_date: "",
    contract_start_date: "",
    contract_end_date: "",
    contract_type: "fixed_term",
    contract_count: 1,
    birthday: "",
    education: "",
    school: "",
    major: "",
    id_card_type: "id_card",
    id_card_no: "",
    emergency_contact_name: "",
    emergency_contact_relation: "",
    emergency_contact_phone: "",
    work_location: "深圳",
    monthly_salary: 22000.0,
    custom_fields_json: "{}",
    notes: "由组织架构自动同步导入",
    created_by: 1,
    created_at: now,
    updated_at: now,
  })
  app.store.insert_employee({
    id: "emp_unlinked_email",
    userid: 0,
    employee_no: "EMP-2026-002",
    name: "易洋平",
    english_name: "",
    avatar: "",
    gender: "unknown",
    phone: "",
    email: "yyp@example.com",
    department_id: 0,
    department_name: "",
    position: "",
    job_level: "P8",
    manager_id: "",
    manager_userid: 0,
    manager_name: "",
    employment_type: "full_time",
    status: "active",
    hire_date: "2022-01-01",
    probation_end_date: "",
    regular_date: "",
    resign_date: "",
    contract_start_date: "",
    contract_end_date: "",
    contract_type: "fixed_term",
    contract_count: 1,
    birthday: "",
    education: "",
    school: "",
    major: "",
    id_card_type: "id_card",
    id_card_no: "",
    emergency_contact_name: "",
    emergency_contact_relation: "",
    emergency_contact_phone: "",
    work_location: "",
    monthly_salary: 0.0,
    custom_fields_json: "{}",
    notes: "手工建档未关联账号",
    created_by: 1,
    created_at: now,
    updated_at: now,
  })

  app.set_org_sync_hook(
    Some(_tok => {
      let depts : Array[@plugin_kit.DepartmentInfo] = [
        {
          id: 23,
          name: "研发部",
          parent_id: 0,
          owner_userid: 164,
          level: 0,
          member_count: 3,
          total_count: 3,
        },
        {
          id: 5,
          name: "开发",
          parent_id: 23,
          owner_userid: 164,
          level: 1,
          member_count: 2,
          total_count: 2,
        },
        {
          id: 6,
          name: "前端组",
          parent_id: 5,
          owner_userid: 164,
          level: 2,
          member_count: 1,
          total_count: 1,
        },
      ]
      let users : Array[@plugin_kit.UserSearchItem] = [
        {
          userid: 10,
          nickname: "何翔",
          email: "hexiang@example.com",
          userimg: "",
          profession: "前端开发工程师",
          department: [5, 6, 23],
          department_name: "",
          bot: false,
        },
        {
          userid: 164,
          nickname: "易洋平",
          email: "yyp@example.com",
          userimg: "",
          profession: "研发总监",
          department: [5, 6, 23],
          department_name: "",
          bot: false,
        },
        {
          userid: 999,
          nickname: "未入部门成员",
          email: "nodept@example.com",
          userimg: "",
          profession: "null",
          department: [],
          department_name: "",
          bot: false,
        },
      ]
      (depts, users)
    }),
  )

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  let base = "http://127.0.0.1:\{srv.addr.port()}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))

    let admin_hdrs : Map[@http.CaseInsensitiveString, String] = Map([])
    admin_hdrs["Authorization"] = "Bearer admin-token"

    // Call via alias POST /api/sync-org
    let (res, body) = @http.post("\{base}/api/sync-org", "{}", headers=admin_hdrs)
    assert_eq(res.code, 200)
    let j = @json.parse(body.text())
    guard j is Object(m) else { fail("expected object") }
    assert_eq(@roster_server.json_int(m, "created", 0), 1)
    assert_eq(@roster_server.json_int(m, "updated", 0), 2)

    // Verify existing placeholder employee got backfilled with leaf dept "前端组", cleaned position,
    // preserved HR fields (phone, workLocation, monthlySalary), and linked manager "易洋平"
    let e10 = app.store.get_employee("emp_existing_empty").unwrap()
    assert_eq(e10.department_id, 6)
    assert_eq(e10.department_name, "前端组")
    assert_eq(e10.position, "前端开发工程师")
    assert_eq(e10.phone, "13800000010")
    assert_eq(e10.work_location, "深圳")
    assert_eq(e10.manager_id, "emp_unlinked_email")
    assert_eq(e10.manager_userid, 164)
    assert_eq(e10.manager_name, "易洋平")

    // Verify unlinked email employee was linked to userid=164 (not duplicated) & got owned top dept "研发部"
    let e164 = app.store.get_employee("emp_unlinked_email").unwrap()
    assert_eq(e164.userid, 164)
    assert_eq(e164.department_id, 23)
    assert_eq(e164.department_name, "研发部")
    assert_eq(e164.position, "研发总监")

    // Verify unassigned host user has "未分配部门" and cleaned empty position (not "null")
    let e999 = app.store.get_employee_by_userid(999).unwrap()
    assert_eq(e999.department_id, 0)
    assert_eq(e999.department_name, "未分配部门")
    assert_eq(e999.position, "")

    // Total employees should be 3 (no duplicate for email-linked user)
    assert_eq(app.store.list_employees().length(), 3)

    srv.close()
  })
}

///|
async test "http: unified-search auth, empty term, pagination, i18n tags, visibility scope & sensitive field protection" {
  let tmp_dir = "/tmp/roster_search_test_" + @plugin_kit.random_hex(6)
  let uploads_dir = "\{tmp_dir}/uploads"
  @fs.mkdir(uploads_dir, permission=0o755, recursive=true, allow_exist=true)
  let db_path = "\{tmp_dir}/roster.db"
  let app = make_test_app(db_path, uploads_dir, skip_seed=false)
  defer {
    app.close()
    @fs.rmdir(tmp_dir, recursive=true) catch { _ => () }
  }

  // Link regular staff user (userid=202) to a dedicated employee with sensitive fields
  let now = @plugin_kit.now_iso()
  app.store.insert_employee({
    id: "emp_staff_202",
    userid: 202,
    employee_no: "EMP-2026-202",
    name: "张明远",
    english_name: "Mingyuan Zhang",
    avatar: "",
    gender: "male",
    phone: "13912345678",
    email: "mingyuan.zhang@example.com",
    department_id: 201,
    department_name: "质量保障部",
    position: "自动化测试工程师",
    job_level: "P6",
    manager_id: "emp_seed_01",
    manager_userid: 0,
    manager_name: "林致远",
    employment_type: "full_time",
    status: "probation",
    hire_date: "2026-10-01",
    probation_end_date: "2027-01-01",
    regular_date: "",
    resign_date: "",
    contract_start_date: "2026-10-01",
    contract_end_date: "2029-10-01",
    contract_type: "fixed_term",
    contract_count: 1,
    birthday: "1996-08-08",
    education: "bachelor",
    school: "同济大学",
    major: "软件工程",
    id_card_type: "id_card",
    id_card_no: "310101199608089999",
    emergency_contact_name: "张先生秘联",
    emergency_contact_relation: "父亲",
    emergency_contact_phone: "13700009999",
    work_location: "深圳前海 · T2",
    monthly_salary: 27890.0,
    custom_fields_json: "{\"bank_name\":\"私密测试银行\"}",
    notes: "内部薪资谈判私密备注XYZ",
    created_by: 1,
    created_at: now,
    updated_at: now,
  })

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  let base = "http://127.0.0.1:\{srv.addr.port()}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))

    // 1. Unauthenticated returns 401
    let (unauth_res, _) = @http.get("\{base}/api/unified-search?term=EMP")
    assert_eq(unauth_res.code, 401)

    let admin_zh : Map[@http.CaseInsensitiveString, String] = Map([])
    admin_zh["Authorization"] = "Bearer admin-token"
    admin_zh["Accept-Language"] = "zh-CN,zh;q=0.9"

    let admin_en : Map[@http.CaseInsensitiveString, String] = Map([])
    admin_en["Authorization"] = "Bearer admin-token"
    admin_en["Accept-Language"] = "en-US,en;q=0.9"

    let staff_zh : Map[@http.CaseInsensitiveString, String] = Map([])
    staff_zh["Authorization"] = "Bearer staff-token"
    staff_zh["Accept-Language"] = "zh-CN"

    // 2. Empty term returns empty entries, isPaginated=false, cursor=null
    let (empty_res, empty_body) = @http.get(
      "\{base}/api/unified-search?term=%20%20",
      headers=admin_zh,
    )
    assert_eq(empty_res.code, 200)
    guard @json.parse(empty_body.text()) is Object(em) else {
      fail("expected json object")
    }
    guard em.get("entries") is Some(Array(empty_arr)) else {
      fail("expected entries array")
    }
    assert_eq(empty_arr.length(), 0)
    assert_eq(@roster_server.json_bool(em, "isPaginated", true), false)
    assert_true(em.get("cursor") is Some(Null))

    // 3. Pagination & fallback `q` parameter for admin (matches multiple EMP- records)
    let (p1_res, p1_body) = @http.get(
      "\{base}/api/unified-search?q=emp-&limit=2&cursor=0",
      headers=admin_zh,
    )
    assert_eq(p1_res.code, 200)
    guard @json.parse(p1_body.text()) is Object(p1m) else {
      fail("expected page 1 object")
    }
    guard p1m.get("entries") is Some(Array(p1_entries)) else {
      fail("expected page 1 entries")
    }
    assert_eq(p1_entries.length(), 2)
    assert_eq(@roster_server.json_bool(p1m, "isPaginated", false), true)
    assert_eq(@roster_server.json_str(p1m, "cursor", ""), "2")

    let (p2_res, p2_body) = @http.get(
      "\{base}/api/unified-search?term=EMP-&limit=2&cursor=2",
      headers=admin_zh,
    )
    assert_eq(p2_res.code, 200)
    guard @json.parse(p2_body.text()) is Object(p2m) else {
      fail("expected page 2 object")
    }
    guard p2m.get("entries") is Some(Array(p2_entries)) else {
      fail("expected page 2 entries")
    }
    assert_eq(p2_entries.length(), 2)
    // Verify page 1 and page 2 IDs do not overlap
    guard p1_entries[0] is Object(e0) && p2_entries[0] is Object(e2) else {
      fail("expected entry objects")
    }
    assert_true(
      @roster_server.json_str(e0, "id", "") !=
      @roster_server.json_str(e2, "id", ""),
    )

    // Verify cursor past end returns empty & isPaginated=false
    let (past_res, past_body) = @http.get(
      "\{base}/api/unified-search?term=EMP-&limit=5&cursor=999",
      headers=admin_zh,
    )
    assert_eq(past_res.code, 200)
    guard @json.parse(past_body.text()) is Object(pm_past) else {
      fail("expected past cursor object")
    }
    guard pm_past.get("entries") is Some(Array(past_entries)) else {
      fail("expected past entries")
    }
    assert_eq(past_entries.length(), 0)
    assert_eq(@roster_server.json_bool(pm_past, "isPaginated", true), false)

    // 4. Verify tags <= 3, valid tones, Chinese & English Accept-Language localization, and open.query
    let valid_tones = ["success", "danger", "warning", "info", "muted"]
    let (zh_res, zh_body) = @http.get(
      "\{base}/api/unified-search?term=emp-2026-202",
      headers=admin_zh,
    )
    assert_eq(zh_res.code, 200)
    guard @json.parse(zh_body.text()) is Object(zm) &&
      zm.get("entries") is Some(Array(z_entries)) &&
      z_entries.length() == 1 &&
      z_entries[0] is Object(ze) else {
      fail("expected 1 zh entry")
    }
    assert_eq(@roster_server.json_str(ze, "id", ""), "emp_staff_202")
    assert_eq(@roster_server.json_str(ze, "title", ""), "张明远")
    assert_true(@roster_server.json_str(ze, "desc", "").contains("质量保障部"))
    assert_true(@roster_server.json_str(ze, "desc", "").contains("深圳前海"))
    guard ze.get("tags") is Some(Array(z_tags)) else { fail("expected tags") }
    assert_true(z_tags.length() > 0 && z_tags.length() <= 3)
    for t in z_tags {
      guard t is Object(tm) else { fail("expected tag object") }
      let tone = @roster_server.json_str(tm, "tone", "")
      assert_true(valid_tones.contains(tone))
    }
    assert_true(zh_body.text().contains("试用期"))
    guard ze.get("open") is Some(Object(open_m)) &&
      open_m.get("query") is Some(Object(oq)) else {
      fail("expected open object with query")
    }
    assert_eq(@roster_server.json_str(open_m, "key", ""), "home")
    assert_eq(@roster_server.json_str(oq, "employeeId", ""), "emp_staff_202")

    // English locale returns English tags
    let (en_res, en_body) = @http.get(
      "\{base}/api/unified-search?term=mingyuan",
      headers=admin_en,
    )
    assert_eq(en_res.code, 200)
    assert_true(en_body.text().contains("\"Probation\""))
    assert_true(en_body.text().contains("\"Full-time\""))

    // 5. Permission scope: regular staff sees ONLY their own record, NEVER other employees
    let (staff_own_res, staff_own_body) = @http.get(
      "\{base}/api/unified-search?term=EMP-",
      headers=staff_zh,
    )
    assert_eq(staff_own_res.code, 200)
    guard @json.parse(staff_own_body.text()) is Object(som) &&
      som.get("entries") is Some(Array(so_entries)) else {
      fail("expected staff entries")
    }
    assert_eq(so_entries.length(), 1)
    assert_true(staff_own_body.text().contains("emp_staff_202"))
    assert_false(staff_own_body.text().contains("emp_seed_01"))

    let (staff_other_res, staff_other_body) = @http.get(
      "\{base}/api/unified-search?term=%E6%9E%97%E8%87%B4%E8%BF%9C",
      headers=staff_zh,
    )
    assert_eq(staff_other_res.code, 200)
    guard @json.parse(staff_other_body.text()) is Object(soth) &&
      soth.get("entries") is Some(Array(soth_entries)) else {
      fail("expected staff other entries")
    }
    assert_eq(soth_entries.length(), 0)

    // 6. Sensitive fields must NEVER be matched or leaked in unified search responses
    let sensitive_queries = [
      "310101199608089999",
      "3301061990",
      "27890",
      "38000",
      "13912345678",
      "13800138001",
      "XYZ",
      "13700009999",
    ]
    for sq in sensitive_queries {
      let (s_res, s_body) = @http.get(
        "\{base}/api/unified-search?term=\{sq}",
        headers=admin_zh,
      )
      assert_eq(s_res.code, 200)
      guard @json.parse(s_body.text()) is Object(sm) &&
        sm.get("entries") is Some(Array(s_arr)) else {
        fail("expected sensitive check object")
      }
      assert_eq(s_arr.length(), 0)
    }
    // Verify matched response text does NOT leak sensitive fields
    assert_false(zh_body.text().contains("310101199608089999"))
    assert_false(zh_body.text().contains("27890"))
    assert_false(zh_body.text().contains("13912345678"))
    assert_false(zh_body.text().contains("内部薪资谈判私密备注"))
    assert_false(zh_body.text().contains("私密测试银行"))
    assert_false(zh_body.text().contains("张先生秘联"))

    srv.close()
  })
}
