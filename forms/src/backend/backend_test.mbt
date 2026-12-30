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
fn test_admin() -> @forms_server.AuthUser {
  {
    userid: 10,
    nickname: "测试管理员",
    email: "admin@test.local",
    avatar: "",
    is_admin: true,
    token: "valid-token",
  }
}

///|
fn test_member() -> @forms_server.AuthUser {
  {
    userid: 20,
    nickname: "普通成员",
    email: "member@test.local",
    avatar: "",
    is_admin: false,
    token: "member-token",
  }
}

///|
fn build_multipart_body(
  boundary : String,
  fields : Array[(String, String)],
  file_field : (String, String, String, Bytes)?,
) -> Bytes {
  let out : Array[Byte] = []
  let push_str = (s : String) => {
    for b in @utf8.encode(s) {
      out.push(b)
    }
  }
  for f in fields {
    let (k, v) = f
    push_str("--\{boundary}\r\n")
    push_str("Content-Disposition: form-data; name=\"\{k}\"\r\n\r\n")
    push_str(v)
    push_str("\r\n")
  }
  if file_field is Some((name, filename, content_type, data)) {
    push_str("--\{boundary}\r\n")
    push_str(
      "Content-Disposition: form-data; name=\"\{name}\"; filename=\"\{filename}\"\r\n",
    )
    push_str("Content-Type: \{content_type}\r\n\r\n")
    for b in data {
      out.push(b)
    }
    push_str("\r\n")
  }
  push_str("--\{boundary}--\r\n")
  Bytes::from_array(out)
}

///|
async fn with_test_server(
  skip_seed~ : Bool = false,
  custom_db_path? : String,
  run : async (
    @forms_server.AppState,
    String,
    Array[(Int32, String)],
    Array[(Int32, String)],
  ) -> Unit,
) -> Unit {
  let tmp = @fs.tmpdir(prefix="forms_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })

  let sdir = "\{tmp}/public"
  let udir = "\{tmp}/uploads"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir("\{sdir}/assets", permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(udir, permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file(
    "\{sdir}/index.html",
    "<!doctype html><html><body>Forms SPA</body></html>",
  )
  @fs.write_file("\{sdir}/assets/app.js", "console.log('forms-ok');")

  let db_path = custom_db_path.unwrap_or("\{tmp}/forms.db")
  let config : @forms_server.AppConfig = {
    db_path,
    uploads_dir: udir,
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "forms",
    app_secret: "",
    version: @forms_server.APP_VERSION,
    admin_user_ids: [10],
    skip_seed,
    dev_bypass_auth: false,
  }
  let app = @forms_server.AppState::init(config)
  defer app.close()

  let sent_notifies : Array[(Int32, String)] = []
  let sent_groups : Array[(Int32, String)] = []
  app.set_auth_hook(
    Some(tok => {
      if tok == "valid-token" {
        Some(test_admin())
      } else if tok == "member-token" {
        Some(test_member())
      } else {
        None
      }
    }),
  )
  app.set_notify_hook(
    Some((uid, text) => {
      sent_notifies.push((uid, text))
      true
    }),
  )
  app.set_group_push_hook(
    Some((did, text) => {
      sent_groups.push((did, text))
      true
    }),
  )
  app.set_badge_hook(Some((_, _) => ()))
  app.set_task_hook(
    Some((_, title, _, _) => (88001, title)),
  )

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  defer srv.close()
  let base_url = "http://127.0.0.1:\{srv.addr.port()}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))
    run(app, base_url, sent_notifies, sent_groups)
  })
}

///|
test "conditional field visibility and hidden required field skipping" {
  let fields : Array[@forms_server.FormField] = [
    {
      id: "q1",
      ftype: "radio",
      title: "是否参加",
      description: None,
      placeholder: None,
      required: true,
      options: Some(["参加", "不参加"]),
      option_quotas: None,
      allow_other: None,
      rating_max: None,
      max_files: None,
      max_file_size_mb: None,
      allowed_extensions: None,
      consent_text: None,
      condition: None,
      page_jump: None,
    },
    {
      id: "q2",
      ftype: "text",
      title: "同行人数",
      description: None,
      placeholder: None,
      required: true,
      options: None,
      option_quotas: None,
      allow_other: None,
      rating_max: None,
      max_files: None,
      max_file_size_mb: None,
      allowed_extensions: None,
      consent_text: None,
      condition: Some({ field_id: "q1", operator: "equals", value: "参加" }),
      page_jump: None,
    },
    {
      id: "q3",
      ftype: "text",
      title: "未选参加说明",
      description: None,
      placeholder: None,
      required: false,
      options: None,
      option_quotas: None,
      allow_other: None,
      rating_max: None,
      max_files: None,
      max_file_size_mb: None,
      allowed_extensions: None,
      consent_text: None,
      condition: Some({ field_id: "q1", operator: "not_equals", value: "参加" }),
      page_jump: None,
    },
  ]

  // Empty source field keeps both equals & not_equals hidden
  assert_false(@forms_server.is_field_visible(fields[1], Map([]), all_fields=fields))
  assert_false(@forms_server.is_field_visible(fields[2], Map([]), all_fields=fields))

  let ans_yes : Map[String, Json] = Map([("q1", Json::string("参加"))])
  let ans_no : Map[String, Json] = Map([("q1", Json::string("不参加"))])
  assert_true(@forms_server.is_field_visible(fields[1], ans_yes, all_fields=fields))
  assert_false(@forms_server.is_field_visible(fields[2], ans_yes, all_fields=fields))
  assert_false(@forms_server.is_field_visible(fields[1], ans_no, all_fields=fields))
  assert_true(@forms_server.is_field_visible(fields[2], ans_no, all_fields=fields))

  // Hidden required field does not fail validation
  let res_hidden = @forms_server.validate_submission_answers(fields, ans_no)
  assert_true(res_hidden.valid)

  // Visible required field fails when empty
  let res_missing = @forms_server.validate_submission_answers(fields, ans_yes)
  assert_false(res_missing.valid)
  assert_true(res_missing.errors.contains("q2"))
}

///|
fn mk_test_field(
  id : String,
  ftype : String,
  title : String,
  required~ : Bool = false,
  options? : Array[String],
  allow_other? : Bool,
  rating_max? : Int32,
  max_files? : Int32,
  consent_text? : String,
  condition? : @forms_server.FieldCondition,
  page_jump? : @forms_server.PageJumpRule,
) -> @forms_server.FormField {
  {
    id,
    ftype,
    title,
    description: None,
    placeholder: None,
    required,
    options,
    option_quotas: None,
    allow_other,
    rating_max,
    max_files,
    max_file_size_mb: None,
    allowed_extensions: None,
    consent_text,
    condition,
    page_jump,
  }
}

///|
test "validates all 18 field types, allowOther, section/page_break skip, and multi-page jump rules" {
  let fields : Array[@forms_server.FormField] = [
    mk_test_field("sec", "section", "分节标题", required=true),
    mk_test_field("f_text", "text", "短文本", required=true),
    mk_test_field("f_ta", "textarea", "多行文本", required=true),
    mk_test_field("f_rad", "radio", "单选", required=true, options=["A", "B"], allow_other=true),
    mk_test_field("f_chk", "checkbox", "多选", required=true, options=["X", "Y"], allow_other=true),
    mk_test_field("f_sel", "select", "下拉", required=true, options=["S1", "S2"]),
    mk_test_field("f_num", "number", "数字", required=true),
    mk_test_field("f_rat", "rating", "评分", required=true, rating_max=5),
    mk_test_field("f_date", "date", "日期", required=true),
    mk_test_field("f_dt", "datetime", "日期时间", required=true),
    mk_test_field("f_email", "email", "邮箱", required=true),
    mk_test_field("f_phone", "phone", "手机", required=true),
    mk_test_field("f_url", "url", "网址", required=true),
    mk_test_field("f_img", "image", "图片", required=true, max_files=2),
    mk_test_field("f_file", "file", "附件", required=true, max_files=2),
    mk_test_field("f_sig", "signature", "签名", required=true),
    mk_test_field("f_con", "consent", "条款", required=true, consent_text="同意条款"),
  ]

  // Invalid inputs across all interactive types (section never fails)
  let bad_answers : Map[String, Json] = Map([
    ("f_text", Json::string("")),
    ("f_ta", Json::string("   ")),
    ("f_rad", Json::string("__other__:   ")),
    ("f_chk", Json::array([Json::string("X"), Json::string("__other__:")])),
    ("f_sel", Json::string("INVALID")),
    ("f_num", Json::string("not-num")),
    ("f_rat", Json::number(9.0)),
    ("f_date", Json::string("2026/12/25")),
    ("f_dt", Json::string("bad-dt")),
    ("f_email", Json::string("bad-email")),
    ("f_phone", Json::string("abc")),
    ("f_url", Json::string("ftp://bad.example.com")),
    ("f_img", Json::array([])),
    ("f_file", Json::string("not-array")),
    ("f_sig", Json::string("invalid-sig")),
    ("f_con", Json::boolean(false)),
  ])
  let bad_res = @forms_server.validate_submission_answers(fields, bad_answers)
  assert_false(bad_res.valid)
  assert_false(bad_res.errors.contains("sec"))
  assert_eq(bad_res.errors.length(), 16)

  // Valid inputs across all 16 interactive types + section skipped
  let img_ref = Json::object(
    Map([
      ("id", Json::string("upl_0123456789abcdef0123")),
      ("name", Json::string("shot.png")),
      ("size", Json::number(1024.0)),
      ("mimeType", Json::string("image/png")),
      ("url", Json::string("/apps/forms/api/uploads/upl_0123456789abcdef0123")),
      ("kind", Json::string("image")),
    ]),
  )
  let file_ref = Json::object(
    Map([
      ("id", Json::string("upl_abcdef0123456789abcd")),
      ("name", Json::string("doc.pdf")),
      ("size", Json::number(2048.0)),
      ("mimeType", Json::string("application/pdf")),
      ("url", Json::string("/apps/forms/api/uploads/upl_abcdef0123456789abcd")),
      ("kind", Json::string("file")),
    ]),
  )
  let good_answers : Map[String, Json] = Map([
    ("f_text", Json::string("张三")),
    ("f_ta", Json::string("详细内容")),
    ("f_rad", Json::string("__other__:线下推荐")),
    ("f_chk", Json::array([Json::string("X"), Json::string("__other__:补充项")])),
    ("f_sel", Json::string("S1")),
    ("f_num", Json::number(42.5)),
    ("f_rat", Json::number(5.0)),
    ("f_date", Json::string("2026-12-25")),
    ("f_dt", Json::string("2026-12-25 14:30")),
    ("f_email", Json::string("ok@example.com")),
    ("f_phone", Json::string("13800138000")),
    ("f_url", Json::string("https://www.dootask.com")),
    ("f_img", Json::array([img_ref])),
    ("f_file", Json::array([file_ref])),
    ("f_sig", Json::string("data:image/png;base64,iVBORw0KGgo=")),
    ("f_con", Json::boolean(true)),
  ])
  let good_res = @forms_server.validate_submission_answers(fields, good_answers)
  assert_true(good_res.valid)
  assert_false(good_res.sanitized_answers.contains("sec"))
  assert_eq(
    good_res.sanitized_answers.get("f_dt"),
    Some(Json::string("2026-12-25T14:30")),
  )

  // Multi-page splitting + empty-page skipping + conditional jump to __submit__
  let multi : Array[@forms_server.FormField] = [
    mk_test_field("q_role", "radio", "身份", required=true, options=["内部员工", "外部客户", "跳过全部"]),
    mk_test_field(
      "pb_2",
      "page_break",
      "第二页",
      page_jump={
        field_id: "q_role",
        operator: "equals",
        value: "跳过全部",
        target_page_id: @forms_server.SUBMIT_PAGE_TARGET,
      },
    ),
    mk_test_field(
      "q_emp",
      "text",
      "工号",
      required=true,
      condition={ field_id: "q_role", operator: "equals", value: "内部员工" },
    ),
    mk_test_field("pb_3", "page_break", "第三页"),
    mk_test_field("q_contact", "text", "联系备注", required=true),
  ]

  let pages = @forms_server.split_form_into_pages(multi)
  assert_eq(pages.length(), 3)

  // External customer auto-skips page 2 (whose only question is hidden) -> goes to page index 2
  let ext_ans : Map[String, Json] = Map([("q_role", Json::string("外部客户"))])
  match @forms_server.resolve_next_page(pages, 0, ext_ans, multi) {
    Goto(idx) => assert_eq(idx, 2)
    Submit => abort("Expected Goto(2)")
  }
  // External customer missing q_contact on page 3 MUST fail validation
  let ext_val = @forms_server.validate_submission_answers(multi, ext_ans)
  assert_false(ext_val.valid)
  assert_true(ext_val.errors.contains("q_contact"))
  assert_false(ext_val.errors.contains("q_emp"))

  // "跳过全部" triggers pageJump -> Submit directly; q_contact on skipped page 3 does NOT fail!
  let skip_ans : Map[String, Json] = Map([("q_role", Json::string("跳过全部"))])
  match @forms_server.resolve_next_page(pages, 0, skip_ans, multi) {
    Submit => ()
    Goto(_) => abort("Expected Submit")
  }
  let skip_val = @forms_server.validate_submission_answers(multi, skip_ans)
  assert_true(skip_val.valid)
}

///|
test "receipt code format, task title template rendering, and .open-micro-app card" {
  let fixed_ms = @plugin_kit.datetime_to_unix_ms(2026, 12, 22, hour=8, minute=0)
  let code = @forms_server.generate_receipt_code("0a1b2c3d", now_ms=fixed_ms)
  assert_true(code.has_prefix("FM-20261222-"))
  assert_eq(code.length(), 16)
  let suffix = code[12:].to_owned()
  assert_false(suffix.contains("0"))
  assert_false(suffix.contains("O"))
  assert_false(suffix.contains("1"))
  assert_false(suffix.contains("I"))

  let fields : Array[@forms_server.FormField] = [
    {
      id: "f_topic",
      ftype: "text",
      title: "主题",
      description: None,
      placeholder: None,
      required: true,
      options: None,
      option_quotas: None,
      allow_other: None,
      rating_max: None,
      max_files: None,
      max_file_size_mb: None,
      allowed_extensions: None,
      consent_text: None,
      condition: None,
      page_jump: None,
    },
  ]
  let rendered = @forms_server.render_task_title_template(
    "[{{form_title}}] {{submitter}} - {{field:f_topic}} ({{receipt_code}})",
    "技术沙龙报名",
    "张三",
    "FM-20261222-A7K9",
    Map([("f_topic", Json::string("AI 工程化"))]),
    fields,
  )
  assert_eq(rendered, "[技术沙龙报名] 张三 - AI 工程化 (FM-20261222-A7K9)")

  let q : Map[String, String] = Map([
    ("formId", "frm_demo_csat"),
    ("responseId", "rsp_demo_01"),
    ("tab", "responses"),
  ])
  let card = @forms_server.build_open_form_card(
    q,
    "查看回复详情",
    app_id="community_kuaifan_forms",
  )
  assert_true(card.contains("class=\"open-micro-app\""))
  assert_true(card.contains("data-app-id=\"community_kuaifan_forms\""))
  assert_true(card.contains("data-app-key=\"detail\""))
  assert_true(card.contains(">查看回复详情</div>"))

  let qa_html = @forms_server.format_qa_html("补充说明", "第一行 <script>\n第二行 & 更多")
  assert_eq(
    qa_html,
    "<p><strong>补充说明：</strong>第一行 &lt;script&gt;</p><p>第二行 &amp; 更多</p>",
  )
  let plain_html = @forms_server.plain_text_to_html_paragraphs("line1\n\nline3")
  assert_eq(plain_html, "<p>line1</p><p><br/></p><p>line3</p>")
}

///|
async test "HTTP security boundary: 401 without Bearer token, health, static SPA & missing assets 404" {
  with_test_server(skip_seed=false, (_, base_url, _, _) => {
    // 1. /api/health returns 200 without auth
    let (h_resp, h_body) = @http.get("\{base_url}/api/health")
    assert_eq(h_resp.code, 200)
    let h_obj = parse_obj(h_body.text())
    assert_eq(h_obj.get("status"), Some(Json::string("ok")))
    assert_eq(h_obj.get("engine"), Some(Json::string("moonbit-native")))
    assert_eq(h_obj.get("version"), Some(Json::string("0.4.1")))

    // 2. All internal /api/* endpoints MUST return 401 without Bearer token
    let protected_gets = [
      "/api/me",
      "/api/forms",
      "/api/templates",
      "/api/projects",
      "/api/dialogs",
      "/api/forms/frm_demo_csat",
      "/api/forms/frm_demo_csat/responses",
      "/api/forms/frm_demo_csat/stats",
      "/api/forms/frm_demo_csat/export",
    ]
    for path in protected_gets {
      let (r, _) = @http.get("\{base_url}\{path}")
      assert_eq(r.code, 401)
    }
    let (r_bad_tok, _) = @http.get(
      "\{base_url}/api/forms",
      headers=bearer_headers("invalid-token"),
    )
    assert_eq(r_bad_tok.code, 401)
    let (r_exp, _) = @http.post(
      "\{base_url}/api/exports",
      "{\"filename\":\"a.xlsx\",\"contentBase64\":\"UEs=\"}",
      headers=json_headers(),
    )
    assert_eq(r_exp.code, 401)
    let (r_sign, _) = @http.post(
      "\{base_url}/api/downloads/sign",
      "{\"fileId\":\"upl_0123456789abcdef0123\"}",
      headers=json_headers(),
    )
    assert_eq(r_sign.code, 401)

    // 3. Static SPA routes & strict 404 on missing /assets/*
    let (spa_root, spa_body) = @http.get("\{base_url}/")
    assert_eq(spa_root.code, 200)
    assert_true(spa_body.text().contains("Forms SPA"))

    let (spa_pub, spa_pub_body) = @http.get("\{base_url}/f/demo-satisfaction")
    assert_eq(spa_pub.code, 200)
    assert_true(spa_pub_body.text().contains("Forms SPA"))

    let (asset_ok, _) = @http.get("\{base_url}/assets/app.js")
    assert_eq(asset_ok.code, 200)

    let (asset_miss, _) = @http.get("\{base_url}/assets/nonexistent-chunk.js")
    assert_eq(asset_miss.code, 404)
  })
}

///|
async test "HTTP forms CRUD, public desensitization, password gate, transactional option quotas & automations" {
  with_test_server(skip_seed=true, (_, base_url, sent_notifies, sent_groups) => {
    let auth = json_headers(token="valid-token")

    // 1. Create form with optionQuotas + password + automations (auto-subscribes creator 10)
    let create_payload =
      #|{
      #|  "title": "沙龙名额限报测试",
      #|  "description": "测试事务性名额防超卖",
      #|  "status": "draft",
      #|  "fields": [
      #|    {
      #|      "id": "f_slot",
      #|      "type": "radio",
      #|      "title": "场次",
      #|      "required": true,
      #|      "options": ["上午场", "下午场"],
      #|      "optionQuotas": {"上午场": 1}
      #|    },
      #|    {
      #|      "id": "f_topic",
      #|      "type": "text",
      #|      "title": "主题",
      #|      "required": true
      #|    }
      #|  ],
      #|  "settings": {
      #|    "accessMode": "password",
      #|    "accessPassword": "secret-password-999",
      #|    "maxResponses": 2,
      #|    "limitOnePerUser": true,
      #|    "autoPushGroupEnabled": true,
      #|    "targetDialogId": 201,
      #|    "autoCreateTaskEnabled": true,
      #|    "targetProjectId": 101,
      #|    "taskTitleTemplate": "[{{form_title}}] {{submitter}} - {{field:f_topic}} ({{receipt_code}})"
      #|  }
      #|}
    let (cr_resp, cr_body) = @http.post(
      "\{base_url}/api/forms",
      create_payload,
      headers=auth,
    )
    assert_eq(cr_resp.code, 201)
    let cr_obj = parse_obj(cr_body.text())
    let form_obj = match cr_obj.get("form") {
      Some(Object(m)) => m
      _ => abort("Missing form object")
    }
    let form_id = @forms_server.json_str(form_obj, "id", "")
    let share_token = @forms_server.json_str(form_obj, "shareToken", "")
    assert_true(form_id.has_prefix("frm_"))
    assert_true(share_token != "")

    // 2. Public GET strictly desensitizes (no accessPassword / notifyUserIds / fields before unlock)
    let (pub_locked_r, pub_locked_b) = @http.get(
      "\{base_url}/api/public/\{share_token}",
    )
    assert_eq(pub_locked_r.code, 200)
    let pub_locked_text = pub_locked_b.text()
    assert_false(pub_locked_text.contains("secret-password-999"))
    assert_false(pub_locked_text.contains("notifyUserIds"))
    assert_false(pub_locked_text.contains("targetDialogId"))
    let pub_locked = match parse_obj(pub_locked_text).get("form") {
      Some(Object(m)) => m
      _ => abort("Missing public form")
    }
    assert_eq(pub_locked.get("requiresPassword"), Some(Json::boolean(true)))
    assert_eq(pub_locked.get("passwordUnlocked"), Some(Json::boolean(false)))
    assert_eq(pub_locked.get("fields"), Some(Json::array([])))

    // Wrong password header -> 403
    let wrong_h : Map[@http.CaseInsensitiveString, String] = Map([])
    wrong_h[@http.CaseInsensitiveString("X-Form-Password")] = "wrong"
    let (pub_wrong_r, _) = @http.get(
      "\{base_url}/api/public/\{share_token}",
      headers=wrong_h,
    )
    assert_eq(pub_wrong_r.code, 403)

    // Right password header -> 200 with fields unlocked
    let ok_h : Map[@http.CaseInsensitiveString, String] = Map([])
    ok_h[@http.CaseInsensitiveString("X-Form-Password")] = "secret-password-999"
    let (pub_ok_r, pub_ok_b) = @http.get(
      "\{base_url}/api/public/\{share_token}",
      headers=ok_h,
    )
    assert_eq(pub_ok_r.code, 200)
    let pub_ok = match parse_obj(pub_ok_b.text()).get("form") {
      Some(Object(m)) => m
      _ => abort("Missing unlocked form")
    }
    assert_eq(pub_ok.get("passwordUnlocked"), Some(Json::boolean(true)))

    // 3. Publish form
    let (st_r, _) = @http.post(
      "\{base_url}/api/forms/\{form_id}/subscription",
      "{\"subscribed\":true}",
      headers=auth,
    )
    assert_eq(st_r.code, 200)

    let client = @http.Client(base_url)
    defer client.close()
    let patch_req = client.request(
      @http.Patch,
      "/api/forms/\{form_id}/status",
      extra_headers=auth,
    )
    let patch_bytes = @utf8.encode("{\"status\":\"published\"}")
    client.write(patch_bytes)
    let patch_resp = client.end_request()
    let _ = client.read_all()
    let _ = patch_req
    assert_eq(patch_resp.code, 200)

    // 4. First submission for 上午场 (quota=1) succeeds, returns receiptCode + auto-linked task + fires group & notify hooks
    let (sub1_r, sub1_b) = @http.post(
      "\{base_url}/api/public/\{share_token}/submit",
      "{\"password\":\"secret-password-999\",\"clientFingerprint\":\"fp-1\",\"submitterName\":\"报名者1\",\"answers\":{\"f_slot\":\"上午场\",\"f_topic\":\"MoonBit\"}}",
      headers=json_headers(),
    )
    assert_eq(sub1_r.code, 201)
    let sub1 = parse_obj(sub1_b.text())
    let rc1 = @forms_server.json_str(sub1, "receiptCode", "")
    assert_true(rc1.has_prefix("FM-"))
    assert_eq(sub1.get("linkedTaskId"), Some(Json::number(88001.0)))
    assert_eq(sent_groups.length(), 1)
    assert_true(sent_groups[0].1.contains("open-micro-app"))
    assert_false(sent_groups[0].1.contains("\n\n- "))
    assert_eq(sent_notifies.length(), 1)

    // Receipt lookup endpoint works without login
    let (rc_r, rc_b) = @http.get(
      "\{base_url}/api/public/\{share_token}/receipt/\{rc1}",
    )
    assert_eq(rc_r.code, 200)
    assert_true(rc_b.text().contains(rc1))

    // 5. Duplicate browser fingerprint blocked -> 400 DUPLICATE_SUBMISSION
    let (dup_r, dup_b) = @http.post(
      "\{base_url}/api/public/\{share_token}/submit",
      "{\"password\":\"secret-password-999\",\"clientFingerprint\":\"fp-1\",\"submitterName\":\"报名者1\",\"answers\":{\"f_slot\":\"下午场\",\"f_topic\":\"重复\"}}",
      headers=json_headers(),
    )
    assert_eq(dup_r.code, 400)
    assert_eq(
      parse_obj(dup_b.text()).get("code"),
      Some(Json::string("DUPLICATE_SUBMISSION")),
    )

    // 6. Second distinct visitor picking 上午场 MUST be rejected by transactional option quota (no overselling!)
    let (over_r, over_b) = @http.post(
      "\{base_url}/api/public/\{share_token}/submit",
      "{\"password\":\"secret-password-999\",\"clientFingerprint\":\"fp-2\",\"submitterName\":\"报名者2\",\"answers\":{\"f_slot\":\"上午场\",\"f_topic\":\"超卖测试\"}}",
      headers=json_headers(),
    )
    assert_eq(over_r.code, 400)
    let over_obj = parse_obj(over_b.text())
    assert_eq(over_obj.get("code"), Some(Json::string("VALIDATION_ERROR")))
    assert_true(over_b.text().contains("名额已满"))

    // 7. Unlimited option 下午场 succeeds (2nd response)
    let (sub2_r, _) = @http.post(
      "\{base_url}/api/public/\{share_token}/submit",
      "{\"password\":\"secret-password-999\",\"clientFingerprint\":\"fp-2\",\"submitterName\":\"报名者2\",\"answers\":{\"f_slot\":\"下午场\",\"f_topic\":\"Rust对比\"}}",
      headers=json_headers(),
    )
    assert_eq(sub2_r.code, 201)

    // 8. 3rd visitor hits maxResponses=2 -> 400 QUOTA_REACHED
    let (max_r, max_b) = @http.post(
      "\{base_url}/api/public/\{share_token}/submit",
      "{\"password\":\"secret-password-999\",\"clientFingerprint\":\"fp-3\",\"submitterName\":\"报名者3\",\"answers\":{\"f_slot\":\"下午场\",\"f_topic\":\"超总上限\"}}",
      headers=json_headers(),
    )
    assert_eq(max_r.code, 400)
    assert_eq(
      parse_obj(max_b.text()).get("code"),
      Some(Json::string("QUOTA_REACHED")),
    )

    // 9. Stats & CSV export reflect exact 2 responses + receipt code
    let (stats_r, stats_b) = @http.get(
      "\{base_url}/api/forms/\{form_id}/stats?days=7",
      headers=bearer_headers("valid-token"),
    )
    assert_eq(stats_r.code, 200)
    let stats = match parse_obj(stats_b.text()).get("stats") {
      Some(Object(m)) => m
      _ => abort("Missing stats")
    }
    assert_eq(stats.get("totalResponses"), Some(Json::number(2.0)))

    let (csv_r, csv_b) = @http.get(
      "\{base_url}/api/forms/\{form_id}/export",
      headers=bearer_headers("valid-token"),
    )
    assert_eq(csv_r.code, 200)
    let csv_txt = csv_b.text()
    assert_true(csv_txt.contains("回执编号"))
    assert_true(csv_txt.contains(rc1))
    assert_true(csv_txt.contains("报名者1"))
  })
}

///|
async test "HTTP upload XSS/dangerous file blocking (400), safe upload, and one-time short links (2nd GET -> 404)" {
  with_test_server(skip_seed=true, (_, base_url, _, _) => {
    let boundary = "----FormsTestBoundary12345"

    // 1. Dangerous extensions & disguised script payloads MUST return HTTP 400
    let dangerous_cases : Array[(String, String, Bytes)] = [
      (
        "evil.svg",
        "image/svg+xml",
        @utf8.encode("<svg xmlns=\"http://www.w3.org/2000/svg\"><script>alert(1)</script></svg>"),
      ),
      (
        "xss.html",
        "text/html",
        @utf8.encode("<!doctype html><script>alert(1)</script>"),
      ),
      ("payload.js", "application/javascript", @utf8.encode("alert(1)")),
      ("shell.php", "application/x-httpd-php", @utf8.encode("<?php system('id'); ?>")),
      ("dropper.exe", "application/octet-stream", @utf8.encode("MZfake")),
      (
        "disguised.txt",
        "text/plain",
        @utf8.encode("hello <script>alert('xss')</script> world"),
      ),
    ]

    for item in dangerous_cases {
      let (fname, ctype, data) = item
      let body = build_multipart_body(
        boundary,
        [("kind", "file")],
        Some(("file", fname, ctype, data)),
      )
      let h = bearer_headers("valid-token")
      h[@http.CaseInsensitiveString("Content-Type")] =
        "multipart/form-data; boundary=\{boundary}"
      let (r, _) = @http.post("\{base_url}/api/uploads", body, headers=h)
      assert_eq(r.code, 400)
    }

    // 2. Valid PNG upload (with real PNG header magic bytes) succeeds -> 201
    let png_bytes = Bytes::from_array([
      b'\x89', b'\x50', b'\x4E', b'\x47', b'\x0D', b'\x0A', b'\x1A', b'\x0A',
      b'\x00', b'\x00', b'\x00', b'\x0D', b'\x49', b'\x48', b'\x44', b'\x52',
    ])
    let ok_body = build_multipart_body(
      boundary,
      [("kind", "image")],
      Some(("file", "photo.png", "image/png", png_bytes)),
    )
    let h_ok = bearer_headers("valid-token")
    h_ok[@http.CaseInsensitiveString("Content-Type")] =
      "multipart/form-data; boundary=\{boundary}"
    let (up_r, up_b) = @http.post("\{base_url}/api/uploads", ok_body, headers=h_ok)
    assert_eq(up_r.code, 201)
    let file_obj = match parse_obj(up_b.text()).get("file") {
      Some(Object(m)) => m
      _ => abort("Missing file ref")
    }
    let file_id = @forms_server.json_str(file_obj, "id", "")
    assert_true(file_id.has_prefix("upl_"))

    // 3. Direct image serve works
    let (img_r, img_b) = @http.get("\{base_url}/api/uploads/\{file_id}")
    assert_eq(img_r.code, 200)
    assert_eq(img_b.binary(), png_bytes)

    // 4. Sign short download link -> 1st GET returns 200, 2nd GET returns 404 (one-time!)
    let (sign_r, sign_b) = @http.post(
      "\{base_url}/api/downloads/sign",
      "{\"fileId\":\"\{file_id}\"}",
      headers=json_headers(token="valid-token"),
    )
    assert_eq(sign_r.code, 200)
    let dl_token = @forms_server.json_str(parse_obj(sign_b.text()), "token", "")
    assert_true(dl_token != "")

    let (dl1_r, dl1_b) = @http.get("\{base_url}/api/downloads/\{dl_token}")
    assert_eq(dl1_r.code, 200)
    assert_eq(dl1_b.binary(), png_bytes)

    let (dl2_r, _) = @http.get("\{base_url}/api/downloads/\{dl_token}")
    assert_eq(dl2_r.code, 404)

    // 5. POST /api/exports (SheetJS base64 .xlsx) -> 1st GET 200 with PK bytes, 2nd GET 404
    let fake_xlsx = Bytes::from_array([b'P', b'K', b'\x03', b'\x04', b'\x14', b'\x00'])
    let b64 = @plugin_kit.base64_encode(fake_xlsx)
    let (exp_r, exp_b) = @http.post(
      "\{base_url}/api/exports",
      "{\"filename\":\"问卷统计.xlsx\",\"contentBase64\":\"\{b64}\"}",
      headers=json_headers(token="valid-token"),
    )
    assert_eq(exp_r.code, 200)
    let exp_obj = parse_obj(exp_b.text())
    let exp_token = @forms_server.json_str(exp_obj, "token", "")
    assert_true(
      @forms_server.json_str(exp_obj, "url", "").has_prefix(
        "/apps/forms/api/downloads/",
      ),
    )

    let (ex1_r, ex1_b) = @http.get("\{base_url}/api/downloads/\{exp_token}")
    assert_eq(ex1_r.code, 200)
    assert_eq(ex1_b.binary(), fake_xlsx)

    let (ex2_r, _) = @http.get("\{base_url}/api/downloads/\{exp_token}")
    assert_eq(ex2_r.code, 404)
  })
}

///|
async test "100% SQLite compatibility with legacy 0.3.2 database schema and data" {
  let tmp = @fs.tmpdir(prefix="forms_legacy_032_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })
  let legacy_db_path = "\{tmp}/forms.db"

  // Create a database with the exact legacy 0.1.0/0.3.2 SQLite schema (including pre-receipt_code table)
  let conn = @sqlite3.Connection::open(legacy_db_path) catch {
    e => abort("Failed to open legacy db: \{@debug.to_string(e)}")
  }
  let setup_sql =
    #|CREATE TABLE forms (
    #|  id TEXT PRIMARY KEY,
    #|  share_token TEXT NOT NULL UNIQUE,
    #|  title TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'draft',
    #|  fields_json TEXT NOT NULL DEFAULT '[]',
    #|  settings_json TEXT NOT NULL DEFAULT '{}',
    #|  creator_id INTEGER NOT NULL DEFAULT 0,
    #|  creator_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE form_responses (
    #|  id TEXT PRIMARY KEY,
    #|  form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    #|  answers_json TEXT NOT NULL DEFAULT '{}',
    #|  submitter_id INTEGER,
    #|  submitter_name TEXT NOT NULL DEFAULT '',
    #|  submitter_avatar TEXT NOT NULL DEFAULT '',
    #|  is_anonymous INTEGER NOT NULL DEFAULT 0,
    #|  client_fingerprint TEXT,
    #|  linked_task_id INTEGER,
    #|  linked_project_id INTEGER,
    #|  linked_task_title TEXT,
    #|  submitted_at TEXT NOT NULL
    #|);
    #|CREATE TABLE sys_settings (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL
    #|);
    #|CREATE TABLE user_unread_counts (
    #|  userid INTEGER PRIMARY KEY,
    #|  unread_count INTEGER NOT NULL DEFAULT 0,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE uploaded_files (
    #|  id TEXT PRIMARY KEY,
    #|  form_id TEXT,
    #|  field_id TEXT,
    #|  kind TEXT NOT NULL,
    #|  original_name TEXT NOT NULL,
    #|  stored_name TEXT NOT NULL,
    #|  mime_type TEXT NOT NULL,
    #|  size INTEGER NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
    #|INSERT INTO forms VALUES (
    #|  'frm_legacy_032',
    #|  'legacy-token-032',
    #|  '旧版 0.3.2 历史问卷',
    #|  '原地升级兼容性测试',
    #|  'published',
    #|  '[{"id":"q_opt","type":"radio","title":"选项","required":true,"options":["甲","乙"],"optionQuotas":{"甲":2}}]',
    #|  '{"accessMode":"public","anonymous":false,"accessPassword":"","maxResponses":10,"deadlineAt":null,"limitOnePerUser":false,"successMessage":"感谢旧版提交","notifyUserIds":[10]}',
    #|  10,
    #|  '历史创建人',
    #|  '2026-10-01T08:00:00.000Z',
    #|  '2026-10-01T08:00:00.000Z'
    #|);
    #|INSERT INTO form_responses VALUES (
    #|  'rsp_legacy_001',
    #|  'frm_legacy_032',
    #|  '{"q_opt":"甲"}',
    #|  NULL,
    #|  '历史访客',
    #|  '',
    #|  0,
    #|  'fp-legacy',
    #|  5501,
    #|  101,
    #|  '历史关联任务',
    #|  '2026-10-02T09:00:00.000Z'
    #|);
    #|INSERT INTO sys_settings VALUES ('bot_userid', '999'), ('bot_token', 'bot_legacy_tok'), ('bot_name', '表单与问卷');
  let mut rem : StringView = setup_sql[:]
  while true {
    match (conn.prepare_next(rem) catch { e => abort("sql: \{@debug.to_string(e)}") }) {
      None => break
      Some((st, rest)) => {
        while (st.step() catch { _ => false }) {
          ()
        }
        st.finalize() catch { _ => () }
        rem = rest
      }
    }
  }
  conn.close() catch { _ => () }

  // Open the legacy DB with 0.4.0 MoonBit server (skip_seed=false MUST NOT overwrite existing data)
  with_test_server(skip_seed=false, custom_db_path=legacy_db_path, (
    app,
    base_url,
    _,
    _,
  ) => {
    // Verify WAL mode enabled
    let jm = app.store.journal_mode().to_lower()
    assert_eq(jm, "wal")

    // Verify legacy form is intact (no extra seed forms added)
    let (list_r, list_b) = @http.get(
      "\{base_url}/api/forms",
      headers=bearer_headers("valid-token"),
    )
    assert_eq(list_r.code, 200)
    let list_obj = parse_obj(list_b.text())
    assert_eq(list_obj.get("total"), Some(Json::number(1.0)))
    assert_true(list_b.text().contains("旧版 0.3.2 历史问卷"))

    // Verify legacy bot config preserved in /api/me
    let (me_r, me_b) = @http.get(
      "\{base_url}/api/me",
      headers=bearer_headers("valid-token"),
    )
    assert_eq(me_r.code, 200)
    assert_eq(parse_obj(me_b.text()).get("botReady"), Some(Json::boolean(true)))

    // Verify legacy optionUsage counts existing response ("甲" == 1 out of quota 2)
    let (pub_r, pub_b) = @http.get("\{base_url}/api/public/legacy-token-032")
    assert_eq(pub_r.code, 200)
    assert_true(pub_b.text().contains("\"甲\":1"))

    // Submit 2nd "甲" succeeds (hits quota 2), 3rd "甲" blocked -> proves legacy + new writes coexist
    let (s2_r, s2_b) = @http.post(
      "\{base_url}/api/public/legacy-token-032/submit",
      "{\"submitterName\":\"新版访客\",\"answers\":{\"q_opt\":\"甲\"}}",
      headers=json_headers(),
    )
    assert_eq(s2_r.code, 201)
    assert_true(parse_obj(s2_b.text()).contains("receiptCode"))

    let (s3_r, _) = @http.post(
      "\{base_url}/api/public/legacy-token-032/submit",
      "{\"submitterName\":\"超额访客\",\"answers\":{\"q_opt\":\"甲\"}}",
      headers=json_headers(),
    )
    assert_eq(s3_r.code, 400)
  })
}

///|
async test "HTTP templates, duplicate, internal-only access, public upload XSS 400, manual task link & test-notify" {
  with_test_server(skip_seed=false, (_, base_url, sent_notifies, _) => {
    let auth = json_headers(token="valid-token")

    // 1. Seed data has 2 forms
    let (seed_r, seed_b) = @http.get(
      "\{base_url}/api/forms",
      headers=bearer_headers("valid-token"),
    )
    assert_eq(seed_r.code, 200)
    assert_eq(parse_obj(seed_b.text()).get("total"), Some(Json::number(2.0)))

    // 2. Builtin templates list has 4 templates
    let (tpl_r, tpl_b) = @http.get(
      "\{base_url}/api/templates",
      headers=bearer_headers("valid-token"),
    )
    assert_eq(tpl_r.code, 200)
    match parse_obj(tpl_b.text()).get("items") {
      Some(Array(arr)) => assert_eq(arr.length(), 4)
      _ => abort("Expected 4 templates")
    }

    // 3. Create from bug-intake template as published + public upload XSS check
    let (cr_r, cr_b) = @http.post(
      "\{base_url}/api/forms",
      "{\"templateKey\":\"bug-intake\",\"status\":\"published\"}",
      headers=auth,
    )
    assert_eq(cr_r.code, 201)
    let f_obj = match parse_obj(cr_b.text()).get("form") {
      Some(Object(m)) => m
      _ => abort("Missing form")
    }
    let bug_id = @forms_server.json_str(f_obj, "id", "")
    let bug_tok = @forms_server.json_str(f_obj, "shareToken", "")

    // Public upload of SVG on f_screenshots -> 400
    let boundary = "----PublicUploadBound99"
    let svg_body = build_multipart_body(
      boundary,
      [("fieldId", "f_screenshots")],
      Some(
        (
          "file",
          "bad.svg",
          "image/svg+xml",
          @utf8.encode("<svg onload=alert(1)></svg>"),
        ),
      ),
    )
    let h_pub_up : Map[@http.CaseInsensitiveString, String] = Map([])
    h_pub_up[@http.CaseInsensitiveString("Content-Type")] =
      "multipart/form-data; boundary=\{boundary}"
    let (bad_pub_r, _) = @http.post(
      "\{base_url}/api/public/\{bug_tok}/upload",
      svg_body,
      headers=h_pub_up,
    )
    assert_eq(bad_pub_r.code, 400)

    // Duplicate form
    let (dup_r, dup_b) = @http.post(
      "\{base_url}/api/forms/\{bug_id}/duplicate",
      "",
      headers=bearer_headers("valid-token"),
    )
    assert_eq(dup_r.code, 201)
    assert_true(dup_b.text().contains("（副本）"))

    // Test notification endpoint
    let (tn_r, tn_b) = @http.post(
      "\{base_url}/api/forms/\{bug_id}/test-notify",
      "",
      headers=bearer_headers("valid-token"),
    )
    assert_eq(tn_r.code, 200)
    assert_eq(parse_obj(tn_b.text()).get("ok"), Some(Json::boolean(true)))
    assert_eq(sent_notifies.length(), 1)

    // Internal-only form blocks anonymous submit (401 INTERNAL_ONLY) and allows authenticated submit (201)
    let (int_r, int_b) = @http.post(
      "\{base_url}/api/forms",
      "{\"templateKey\":\"anonymous-box\",\"status\":\"published\"}",
      headers=auth,
    )
    assert_eq(int_r.code, 201)
    let int_f = match parse_obj(int_b.text()).get("form") {
      Some(Object(m)) => m
      _ => abort("Missing form")
    }
    let int_id = @forms_server.json_str(int_f, "id", "")
    let int_tok = @forms_server.json_str(int_f, "shareToken", "")

    let int_ans = "{\"answers\":{\"f_topic\":\"工具与效率\",\"f_mood\":9,\"f_content\":\"体验非常流畅\"}}"
    let (anon_r, anon_b) = @http.post(
      "\{base_url}/api/public/\{int_tok}/submit",
      int_ans,
      headers=json_headers(),
    )
    assert_eq(anon_r.code, 401)
    assert_eq(
      parse_obj(anon_b.text()).get("code"),
      Some(Json::string("INTERNAL_ONLY")),
    )

    let (auth_sub_r, auth_sub_b) = @http.post(
      "\{base_url}/api/public/\{int_tok}/submit",
      int_ans,
      headers=json_headers(token="member-token"),
    )
    assert_eq(auth_sub_r.code, 201)
    let resp_obj = match parse_obj(auth_sub_b.text()).get("response") {
      Some(Object(m)) => m
      _ => abort("Missing response")
    }
    assert_eq(resp_obj.get("isAnonymous"), Some(Json::boolean(true)))
    assert_eq(resp_obj.get("submitterName"), Some(Json::string("匿名成员")))
    let resp_id = @forms_server.json_str(resp_obj, "id", "")

    // Manual convert response to task
    let (tk_r, tk_b) = @http.post(
      "\{base_url}/api/forms/\{int_id}/responses/\{resp_id}/task",
      "{\"projectId\":101,\"title\":\"跟进匿名建议\"}",
      headers=auth,
    )
    assert_eq(tk_r.code, 200)
    assert_eq(parse_obj(tk_b.text()).get("taskId"), Some(Json::number(88001.0)))
  })
}

///|
fn is_valid_search_tone(tone : String) -> Bool {
  tone == "success" ||
  tone == "danger" ||
  tone == "warning" ||
  tone == "info" ||
  tone == "muted"
}

///|
fn assert_valid_search_entry(entry_json : Json) -> Map[String, Json] raise {
  let obj = match entry_json {
    Object(m) => m
    _ => abort("Expected search entry JSON object")
  }
  let id = @forms_server.json_str(obj, "id", "")
  let title = @forms_server.json_str(obj, "title", "")
  let desc = @forms_server.json_str(obj, "desc", "")
  let activity = @forms_server.json_str(obj, "activity", "")
  assert_true(id != "")
  assert_true(title != "")
  assert_true(activity != "")
  assert_false(desc.contains("<script"))
  assert_false(desc.contains("<p>"))

  match obj.get("tags") {
    Some(Array(tags)) => {
      assert_true(tags.length() <= 3)
      for t in tags {
        match t {
          Object(tm) => {
            assert_true(@forms_server.json_str(tm, "name", "") != "")
            let tone = @forms_server.json_str(tm, "tone", "")
            assert_true(is_valid_search_tone(tone))
          }
          _ => abort("Expected tag object")
        }
      }
    }
    _ => abort("Expected tags array")
  }

  match obj.get("open") {
    Some(Object(om)) => {
      assert_eq(@forms_server.json_str(om, "key", ""), "home")
      match om.get("query") {
        Some(Object(qm)) => {
          assert_true(@forms_server.json_str(qm, "form_id", "") != "")
          for _, v in qm {
            match v {
              String(_) | Number(_, ..) | True | False => ()
              _ => abort("open.query values must be flat string|number|boolean")
            }
          }
        }
        _ => abort("Expected open.query object")
      }
    }
    _ => abort("Expected open object")
  }
  obj
}

///|
fn bearer_lang_headers(
  token : String,
  lang : String,
) -> Map[@http.CaseInsensitiveString, String] {
  let h = bearer_headers(token)
  h[@http.CaseInsensitiveString("Accept-Language")] = lang
  h
}

///|
async test "HTTP federated unified-search: auth, empty term, forms + submissions, visibility filtering, pagination & bilingual tags" {
  with_test_server(skip_seed=false, (_, base_url, _, _) => {
    // 1. Auth boundary: 401 without Bearer token or invalid token
    let (r_unauth, _) = @http.get("\{base_url}/api/unified-search?term=2026")
    assert_eq(r_unauth.code, 401)
    let (r_bad, _) = @http.get(
      "\{base_url}/api/unified-search?term=2026",
      headers=bearer_headers("bad-token"),
    )
    assert_eq(r_bad.code, 401)

    // 2. Empty / whitespace term -> empty result with isPaginated=false & cursor=null
    let (r_empty, b_empty) = @http.get(
      "\{base_url}/api/unified-search?term=%20%20",
      headers=bearer_headers("valid-token"),
    )
    assert_eq(r_empty.code, 200)
    let o_empty = parse_obj(b_empty.text())
    assert_eq(o_empty.get("entries"), Some(Json::array([])))
    assert_eq(o_empty.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(o_empty.get("cursor"), Some(Json::null()))

    // 3. Create fixtures to verify visibility filtering:
    //    a) Admin creates a private DRAFT form with password (should NOT be visible to member, password NEVER searchable)
    let admin_json = json_headers(token="valid-token")
    let member_json = json_headers(token="member-token")
    let (dr_r, dr_b) = @http.post(
      "\{base_url}/api/forms",
      "{\"title\":\"AdminDraftSecret\",\"description\":\"<b>HTML</b> 内部保密草稿\",\"status\":\"draft\",\"fields\":[{\"id\":\"f1\",\"type\":\"text\",\"title\":\"备注\",\"required\":false}],\"settings\":{\"accessMode\":\"password\",\"accessPassword\":\"UltraSecretPwd777\"}}",
      headers=admin_json,
    )
    assert_eq(dr_r.code, 201)
    let draft_id = match parse_obj(dr_b.text()).get("form") {
      Some(Object(m)) => @forms_server.json_str(m, "id", "")
      _ => abort("Missing draft form")
    }

    //    b) Admin creates a PUBLISHED form with 2 submissions: one by guest ("AlphaGuest"), one by member ("普通成员")
    let (pub_r, pub_b) = @http.post(
      "\{base_url}/api/forms",
      "{\"title\":\"QuotaSearchForm\",\"description\":\"联邦搜索测试问卷\",\"status\":\"published\",\"fields\":[{\"id\":\"f_note\",\"type\":\"text\",\"title\":\"补充意见\",\"required\":true}]}",
      headers=admin_json,
    )
    assert_eq(pub_r.code, 201)
    let pub_form = match parse_obj(pub_b.text()).get("form") {
      Some(Object(m)) => m
      _ => abort("Missing pub form")
    }
    let pub_id = @forms_server.json_str(pub_form, "id", "")
    let pub_tok = @forms_server.json_str(pub_form, "shareToken", "")

    let (gs_r, gs_b) = @http.post(
      "\{base_url}/api/public/\{pub_tok}/submit",
      "{\"submitterName\":\"AlphaGuest\",\"answers\":{\"f_note\":\"UniqueGuestToken991\"}}",
      headers=json_headers(),
    )
    assert_eq(gs_r.code, 201)
    let guest_resp_id = match parse_obj(gs_b.text()).get("response") {
      Some(Object(m)) => @forms_server.json_str(m, "id", "")
      _ => abort("Missing guest response")
    }

    let (ms_r, ms_b) = @http.post(
      "\{base_url}/api/forms/\{pub_id}/responses",
      "{\"answers\":{\"f_note\":\"MemberOwnToken882\"}}",
      headers=member_json,
    )
    assert_eq(ms_r.code, 201)
    let member_resp_id = match parse_obj(ms_b.text()).get("response") {
      Some(Object(m)) => @forms_server.json_str(m, "id", "")
      _ => abort("Missing member response")
    }

    //    c) Member creates their OWN published form + receives a guest submission (member IS creator -> can view all submissions)
    let (mf_r, mf_b) = @http.post(
      "\{base_url}/api/forms",
      "{\"title\":\"MemberOwnedForm\",\"description\":\"普通成员创建的表单\",\"status\":\"published\",\"fields\":[{\"id\":\"f_msg\",\"type\":\"text\",\"title\":\"留言\",\"required\":true}]}",
      headers=member_json,
    )
    assert_eq(mf_r.code, 201)
    let mf_tok = match parse_obj(mf_b.text()).get("form") {
      Some(Object(m)) => @forms_server.json_str(m, "shareToken", "")
      _ => abort("Missing member form")
    }
    let (mgs_r, _) = @http.post(
      "\{base_url}/api/public/\{mf_tok}/submit",
      "{\"submitterName\":\"ExternalLead\",\"answers\":{\"f_msg\":\"CreatorVisibleReply773\"}}",
      headers=json_headers(),
    )
    assert_eq(mgs_r.code, 201)

    // 4. Access password is NEVER searchable or leaked (even to admin)
    let (pwd_r, pwd_b) = @http.get(
      "\{base_url}/api/unified-search?term=UltraSecretPwd777",
      headers=bearer_headers("valid-token"),
    )
    assert_eq(pwd_r.code, 200)
    assert_eq(parse_obj(pwd_b.text()).get("entries"), Some(Json::array([])))

    // 5. Visibility filtering: Admin sees AdminDraftSecret (and HTML stripped from desc), Member does NOT
    let (ad_r, ad_b) = @http.get(
      "\{base_url}/api/unified-search?term=AdminDraftSecret",
      headers=bearer_lang_headers("valid-token", "zh-CN"),
    )
    assert_eq(ad_r.code, 200)
    match parse_obj(ad_b.text()).get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 1)
        let e = assert_valid_search_entry(arr[0])
        assert_eq(@forms_server.json_str(e, "id", ""), draft_id)
        assert_true(@forms_server.json_str(e, "desc", "").contains("HTML"))
        assert_false(@forms_server.json_str(e, "desc", "").contains("<b>"))
      }
      _ => abort("Expected admin draft hit")
    }

    let (md_r, md_b) = @http.get(
      "\{base_url}/api/unified-search?term=AdminDraftSecret",
      headers=bearer_headers("member-token"),
    )
    assert_eq(md_r.code, 200)
    assert_eq(parse_obj(md_b.text()).get("entries"), Some(Json::array([])))

    // 6. Submission visibility filtering:
    //    - Guest submission "UniqueGuestToken991" on admin's form: visible to admin, HIDDEN from member
    let (ag_r, ag_b) = @http.get(
      "\{base_url}/api/unified-search?term=UniqueGuestToken991",
      headers=bearer_lang_headers("valid-token", "zh"),
    )
    assert_eq(ag_r.code, 200)
    match parse_obj(ag_b.text()).get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 1)
        let e = assert_valid_search_entry(arr[0])
        assert_eq(@forms_server.json_str(e, "id", ""), guest_resp_id)
        match e.get("open") {
          Some(Object(om)) =>
            match om.get("query") {
              Some(Object(qm)) => {
                assert_eq(@forms_server.json_str(qm, "form_id", ""), pub_id)
                assert_eq(
                  @forms_server.json_str(qm, "submission_id", ""),
                  guest_resp_id,
                )
                assert_eq(@forms_server.json_str(qm, "tab", ""), "responses")
              }
              _ => abort("Missing query")
            }
          _ => abort("Missing open")
        }
      }
      _ => abort("Expected admin submission hit")
    }

    let (mg_r, mg_b) = @http.get(
      "\{base_url}/api/unified-search?term=UniqueGuestToken991",
      headers=bearer_headers("member-token"),
    )
    assert_eq(mg_r.code, 200)
    assert_eq(parse_obj(mg_b.text()).get("entries"), Some(Json::array([])))

    //    - Member's OWN submission "MemberOwnToken882" on admin's published form: VISIBLE to member
    let (mo_r, mo_b) = @http.get(
      "\{base_url}/api/unified-search?term=MemberOwnToken882",
      headers=bearer_lang_headers("member-token", "en-US"),
    )
    assert_eq(mo_r.code, 200)
    match parse_obj(mo_b.text()).get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 1)
        let e = assert_valid_search_entry(arr[0])
        assert_eq(@forms_server.json_str(e, "id", ""), member_resp_id)
        // Verify English localized tag ("Submission")
        assert_true(mo_b.text().contains("\"Submission\""))
      }
      _ => abort("Expected member own submission hit")
    }

    //    - Guest submission on Member's OWN form ("CreatorVisibleReply773"): VISIBLE to member (creator)
    let (mc_r, mc_b) = @http.get(
      "\{base_url}/api/unified-search?q=CreatorVisibleReply773",
      headers=bearer_lang_headers("member-token", "zh"),
    )
    assert_eq(mc_r.code, 200)
    match parse_obj(mc_b.text()).get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 1)
        let _ = assert_valid_search_entry(arr[0])
        assert_true(mc_b.text().contains("\"提交记录\""))
      }
      _ => abort("Expected creator-visible submission hit via q fallback")
    }

    // 7. Pagination cursor & limit clamping (seed form "2026" has 1 form + 8 seed responses = 9 entries for admin)
    let seen_ids : Map[String, Bool] = Map([])
    let mut cur_cursor : String? = Some("0")
    let mut pages = 0
    while cur_cursor is Some(c) && pages < 10 {
      pages += 1
      let (pr, pb) = @http.get(
        "\{base_url}/api/unified-search?term=2026&limit=3&cursor=\{c}",
        headers=bearer_lang_headers("valid-token", "zh"),
      )
      assert_eq(pr.code, 200)
      let po = parse_obj(pb.text())
      match po.get("entries") {
        Some(Array(arr)) => {
          assert_true(arr.length() <= 3)
          for item in arr {
            let e = assert_valid_search_entry(item)
            let eid = @forms_server.json_str(e, "id", "")
            assert_false(seen_ids.contains(eid))
            seen_ids[eid] = true
          }
        }
        _ => abort("Expected entries array")
      }
      let is_pag = @forms_server.json_bool(po, "isPaginated", false)
      if is_pag {
        let next_c = @forms_server.json_str(po, "cursor", "")
        assert_true(next_c != "")
        cur_cursor = Some(next_c)
      } else {
        assert_eq(po.get("cursor"), Some(Json::null()))
        cur_cursor = None
      }
    }
    // Should have walked across multiple pages and found form + seed submissions
    assert_true(pages >= 3)
    assert_true(seen_ids.contains("frm_demo_csat"))
    assert_true(seen_ids.contains("rsp_demo_01"))

    // 8. Out-of-bounds cursor returns empty entries, isPaginated=false, cursor=null
    let (oob_r, oob_b) = @http.get(
      "\{base_url}/api/unified-search?term=2026&limit=100&cursor=9999",
      headers=bearer_headers("valid-token"),
    )
    assert_eq(oob_r.code, 200)
    let oob_o = parse_obj(oob_b.text())
    assert_eq(oob_o.get("entries"), Some(Json::array([])))
    assert_eq(oob_o.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(oob_o.get("cursor"), Some(Json::null()))
  })
}
