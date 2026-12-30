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
fn admin_user() -> @academy_server.AuthUser {
  {
    userid: 101,
    nickname: "周培训",
    email: "admin@company.com",
    avatar: "/uploads/admin.png",
    is_admin: true,
    token: "dta_admin_token",
  }
}

///|
fn learner_user() -> @academy_server.AuthUser {
  {
    userid: 202,
    nickname: "王小明",
    email: "xiaoming@company.com",
    avatar: "/uploads/learner.png",
    is_admin: false,
    token: "dta_learner_token",
  }
}

///|
async fn with_test_server(
  skip_seed~ : Bool = false,
  run : async (
    @academy_server.AppState,
    String,
    Array[(String, Int32, String)],
    Array[(Int32, Int32)],
  ) -> Unit,
) -> Unit {
  let tmp = @fs.tmpdir(prefix="academy_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })

  let sdir = "\{tmp}/public"
  let udir = "\{tmp}/uploads"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir("\{sdir}/assets", permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(udir, permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file(
    "\{sdir}/index.html",
    "<!doctype html><html><body>Academy SPA</body></html>",
  )
  @fs.write_file("\{sdir}/assets/main.js", "console.log('academy');")
  @fs.write_file("\{sdir}/assets/main.js.br", "PRECOMPRESSED_BROTLI")
  @fs.write_file("\{sdir}/assets/main.js.gz", "PRECOMPRESSED_GZIP")

  let config : @academy_server.AppConfig = {
    db_path: "\{tmp}/academy.db",
    uploads_dir: udir,
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "academy",
    app_secret: "",
    version: "0.1.0",
    admin_user_ids: [101],
    skip_seed,
    dev_bypass_auth: false,
  }
  let app = @academy_server.AppState::init(config)
  defer app.close()

  let sent_msgs : Array[(String, Int32, String)] = []
  let badge_updates : Array[(Int32, Int32)] = []

  app.set_auth_hook(
    Some(tok => if tok == "dta_admin_token" {
      Some(admin_user())
    } else if tok == "dta_learner_token" {
      Some(learner_user())
    } else {
      None
    }),
  )
  app.set_message_hook(
    Some((kind, target_id, text) => {
      sent_msgs.push((kind, target_id, text))
      (true, "")
    }),
  )
  app.set_badge_hook(Some((uid, count) => badge_updates.push((uid, count))))

  let addr = @socket.Addr::parse("127.0.0.1:0")
  let srv = @http.Server(addr, reuse_addr=true)
  let base_url = "http://\{srv.addr}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))
    run(app, base_url, sent_msgs, badge_updates)
    srv.close()
  })
}

///|
/// 1. Domain unit test: Multi-choice partial credit ("half" vs "all"), blank, judge, essay, and name masking.
test "domain grading engine and privacy name masking" {
  let q_multi_half : @academy_server.PaperQuestion = {
    question_id: "q-m1",
    q_type: "multiple",
    category: "安全",
    difficulty: "medium",
    stem: "多选题",
    options: [
      { key: "A", text: "1" },
      { key: "B", text: "2" },
      { key: "C", text: "3" },
      { key: "D", text: "4" },
    ],
    correct_answer: Json::array([
      Json::string("A"),
      Json::string("B"),
      Json::string("D"),
    ]),
    explanation: "",
    score: 20.0,
    partial_credit_rule: "half",
  }
  // Full correct -> 20
  let r_full = @academy_server.grade_paper_question(
    q_multi_half,
    Some(Json::array([Json::string("D"), Json::string("A"), Json::string("B")])),
  )
  assert_eq(r_full.awarded, 20.0)
  assert_true(r_full.correct)

  // Missing one option under "half" -> 10.0 partial
  let r_half = @academy_server.grade_paper_question(
    q_multi_half,
    Some(Json::array([Json::string("A"), Json::string("B")])),
  )
  assert_eq(r_half.awarded, 10.0)
  assert_true(r_half.partial)
  assert_false(r_half.correct)

  // Selected a wrong option -> 0
  let r_wrong = @academy_server.grade_paper_question(
    q_multi_half,
    Some(Json::array([Json::string("A"), Json::string("C")])),
  )
  assert_eq(r_wrong.awarded, 0.0)

  // Strict "all" rule -> missing option gets 0
  let q_multi_all = { ..q_multi_half, partial_credit_rule: "all" }
  let r_strict = @academy_server.grade_paper_question(
    q_multi_all,
    Some(Json::array([Json::string("A"), Json::string("B")])),
  )
  assert_eq(r_strict.awarded, 0.0)
  assert_false(r_strict.partial)

  // Blank question accepts variants case-insensitively
  let q_blank : @academy_server.PaperQuestion = {
    question_id: "q-b1",
    q_type: "blank",
    category: "安全",
    difficulty: "easy",
    stem: "填空",
    options: [],
    correct_answer: Json::array([
      Json::string("最小权限"),
      Json::string("Least Privilege"),
    ]),
    explanation: "",
    score: 10.0,
    partial_credit_rule: "half",
  }
  let r_blank = @academy_server.grade_paper_question(
    q_blank,
    Some(Json::string("  least privilege ")),
  )
  assert_eq(r_blank.awarded, 10.0)
  assert_true(r_blank.correct)

  // Privacy masking
  assert_eq(@academy_server.mask_holder_name("张三"), "张*")
  assert_eq(@academy_server.mask_holder_name("王小明"), "王*明")
  assert_eq(@academy_server.mask_holder_name("A"), "*")
}

///|
/// 2. Auth 401 guard, health WAL check, demo seed verification, and precompressed .br/.gz static hosting.
async test "health, 401 auth guard, demo seed, and precompressed br/gz static" {
  with_test_server(async fn(_app, base_url, _msgs, _badges) {
    // Health endpoint (public)
    let (h_res, h_body) = @http.get("\{base_url}/api/health")
    assert_eq(h_res.code, 200)
    let h_obj = parse_obj(h_body.text())
    assert_eq(@academy_server.json_str(h_obj, "journalMode", ""), "wal")

    // Private endpoint without token -> 401
    let (unauth_res, _) = @http.get("\{base_url}/api/me")
    assert_eq(unauth_res.code, 401)
    let (bad_res, _) = @http.get(
      "\{base_url}/api/courses",
      headers=bearer_headers("dta_invalid"),
    )
    assert_eq(bad_res.code, 401)

    // Precompressed .br negotiation + Vary: Accept-Encoding
    let br_h : Map[@http.CaseInsensitiveString, String] = Map([])
    br_h[@http.CaseInsensitiveString("Accept-Encoding")] = "gzip, deflate, br"
    let (br_res, br_body) = @http.get(
      "\{base_url}/apps/academy/assets/main.js",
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
    assert_eq(br_body.text(), "PRECOMPRESSED_BROTLI")

    // Precompressed .gz negotiation
    let gz_h : Map[@http.CaseInsensitiveString, String] = Map([])
    gz_h[@http.CaseInsensitiveString("Accept-Encoding")] = "gzip"
    let (gz_res, gz_body) = @http.get(
      "\{base_url}/assets/main.js",
      headers=gz_h,
    )
    assert_eq(gz_res.code, 200)
    assert_eq(
      gz_res.headers.get(@http.CaseInsensitiveString("content-encoding")),
      Some("gzip"),
    )
    assert_eq(gz_body.text(), "PRECOMPRESSED_GZIP")

    // Missing /assets/* returns 404 (not SPA fallback)
    let (miss_res, _) = @http.get("\{base_url}/assets/nonexistent.js")
    assert_eq(miss_res.code, 404)

    // SPA route (/cert/CERT-2026-XXXXXX) falls back to index.html
    let (spa_res, spa_body) = @http.get("\{base_url}/cert/CERT-2026-ABC123")
    assert_eq(spa_res.code, 200)
    assert_true(spa_body.text().contains("Academy SPA"))

    // Verify demo seed: 2 courses, 12 questions, 2 exams, 1 certificate
    let (c_res, c_body) = @http.get(
      "\{base_url}/api/courses",
      headers=bearer_headers("dta_admin_token"),
    )
    assert_eq(c_res.code, 200)
    let c_items = match parse_obj(c_body.text()).get("items") {
      Some(Array(a)) => a
      _ => abort("missing courses")
    }
    assert_eq(c_items.length(), 2)

    let (q_res, q_body) = @http.get(
      "\{base_url}/api/questions",
      headers=bearer_headers("dta_admin_token"),
    )
    assert_eq(q_res.code, 200)
    let q_items = match parse_obj(q_body.text()).get("items") {
      Some(Array(a)) => a
      _ => abort("missing questions")
    }
    assert_eq(q_items.length(), 12)
  })
}

///|
/// 3. Course-exam unlock, breakpoint draft save & resume, tab-switch counting,
///    manual essay grading, auto-certificate issuance & privacy-isolated public verification.
async test "full lifecycle: course unlock, draft resume, tab-switch, essay grading, cert & public verify" {
  with_test_server(async fn(_app, base_url, sent_msgs, _badges) {
    // Learner tries to start course-linked exam-sec-cert BEFORE finishing required chapters -> 403
    let (locked_res, _) = @http.post(
      "\{base_url}/api/exams/exam-sec-cert/start",
      "",
      headers=json_headers(token="dta_learner_token"),
    )
    assert_eq(locked_res.code, 403)

    // Learner completes both required chapters of course-sec-101
    let (p1, _) = @http.post(
      "\{base_url}/api/courses/course-sec-101/chapters/ch-sec-1/progress",
      "{\"completed\":true,\"addSeconds\":180}",
      headers=json_headers(token="dta_learner_token"),
    )
    assert_eq(p1.code, 200)
    let (p2, p2_body) = @http.post(
      "\{base_url}/api/courses/course-sec-101/chapters/ch-sec-2/progress",
      "{\"completed\":true,\"addSeconds\":240}",
      headers=json_headers(token="dta_learner_token"),
    )
    assert_eq(p2.code, 200)
    assert_true(@academy_server.json_bool(parse_obj(p2_body.text()), "examUnlocked", false))

    // Now learner starts exam-sec-cert -> 201!
    let (s_res, s_body) = @http.post(
      "\{base_url}/api/exams/exam-sec-cert/start",
      "",
      headers=json_headers(token="dta_learner_token"),
    )
    assert_eq(s_res.code, 201)
    let s_obj = parse_obj(s_body.text())
    let att_obj = match s_obj.get("attempt") {
      Some(Object(m)) => m
      _ => abort("missing attempt")
    }
    let att_id = @academy_server.json_str(att_obj, "id", "")
    assert_true(att_id != "")

    // While in_progress, correctAnswer MUST NOT be leaked in paper
    let paper_arr = match att_obj.get("paper") {
      Some(Array(a)) => a
      _ => abort("missing paper")
    }
    assert_eq(paper_arr.length(), 7)
    if paper_arr[0] is Object(first_q) {
      assert_true(first_q.get("correctAnswer") is None)
    }

    // Save breakpoint draft (answers + flagged question)
    let (d_res, _) = @http.put(
      "\{base_url}/api/attempts/\{att_id}/draft",
      "{\"answers\":{\"q-sec-06\":\"最小权限\",\"q-sec-07\":\"1. 开启MFA；2. 禁止外传客户名单；3. 定期审计权限。\"},\"flags\":[\"q-sec-07\"]}",
      headers=json_headers(token="dta_learner_token"),
    )
    assert_eq(d_res.code, 200)

    // Re-calling /start resumes the exact same attempt with lossless draft recovery!
    let (r_res, r_body) = @http.post(
      "\{base_url}/api/exams/exam-sec-cert/start",
      "",
      headers=json_headers(token="dta_learner_token"),
    )
    assert_eq(r_res.code, 200)
    let r_obj = parse_obj(r_body.text())
    assert_true(@academy_server.json_bool(r_obj, "resumed", false))
    let r_att = match r_obj.get("attempt") {
      Some(Object(m)) => m
      _ => abort("missing resumed attempt")
    }
    assert_eq(@academy_server.json_str(r_att, "id", ""), att_id)
    let r_ans = match r_att.get("answers") {
      Some(Object(m)) => m
      _ => abort("missing resumed answers")
    }
    assert_eq(@academy_server.json_str(r_ans, "q-sec-06", ""), "最小权限")

    // Report tab switch -> increments count
    let (sw_res, sw_body) = @http.post(
      "\{base_url}/api/attempts/\{att_id}/tab-switch",
      "{}",
      headers=json_headers(token="dta_learner_token"),
    )
    assert_eq(sw_res.code, 200)
    assert_eq(@academy_server.json_int(parse_obj(sw_body.text()), "tabSwitches", 0), 1)

    // Submit attempt -> because exam has essay q-sec-07, status becomes "pending_review"
    // Also we deliberately answer q-sec-05 wrong ("T") so it enters learner's wrong-question book!
    let (sub_res, sub_body) = @http.post(
      "\{base_url}/api/attempts/\{att_id}/submit",
      "{\"answers\":{\"q-sec-05\":\"T\",\"q-sec-06\":\"最小权限\",\"q-sec-07\":\"1. 开启MFA；2. 禁止外传客户名单；3. 定期审计权限。\"}}",
      headers=json_headers(token="dta_learner_token"),
    )
    assert_eq(sub_res.code, 200)
    let sub_att = match parse_obj(sub_body.text()).get("attempt") {
      Some(Object(m)) => m
      _ => abort("missing submitted attempt")
    }
    assert_eq(@academy_server.json_str(sub_att, "status", ""), "pending_review")

    // Verify wrong question recorded & can be marked mastered
    let (wq_res, wq_body) = @http.get(
      "\{base_url}/api/wrong-questions",
      headers=bearer_headers("dta_learner_token"),
    )
    assert_eq(wq_res.code, 200)
    let wq_items = match parse_obj(wq_body.text()).get("items") {
      Some(Array(a)) => a
      _ => abort("missing wrong questions")
    }
    assert_true(wq_items.length() >= 1)
    let (m_res, _) = @http.post(
      "\{base_url}/api/wrong-questions/q-sec-05/master",
      "{\"mastered\":true}",
      headers=json_headers(token="dta_learner_token"),
    )
    assert_eq(m_res.code, 200)

    // Admin sees attempt in /api/grading/pending and manually grades essay (score 28/30)
    // Wait: objective score here has q-sec-06 = 10, plus 28 = 38 < 60, let's test pass case by also grading or starting open exam.
    // Let's grade essay 28 and also test passing with open exam!
    // Wait: let's make an exam with lower passScore or grade a passing attempt: let's grade demo attempt att-demo-002 (objective 62.5 + 25 = 87.5 >= 60 -> auto issues cert & sends notification!).
    let (g_res, g_body) = @http.post(
      "\{base_url}/api/attempts/att-demo-002/grade",
      "{\"grades\":[{\"questionId\":\"q-sec-07\",\"score\":25,\"comment\":\"条理清晰，措施具体可落地\"}]}",
      headers=json_headers(token="dta_admin_token"),
    )
    assert_eq(g_res.code, 200)
    let g_obj = parse_obj(g_body.text())
    let g_att = match g_obj.get("attempt") {
      Some(Object(m)) => m
      _ => abort("missing graded attempt")
    }
    assert_eq(@academy_server.json_str(g_att, "status", ""), "graded")
    assert_eq(@academy_server.json_double(g_att, "totalScore", 0.0), 87.5)
    assert_true(@academy_server.json_bool(g_att, "passed", false))
    assert_true(@academy_server.json_bool(g_obj, "notified", false))
    assert_true(sent_msgs.length() >= 1)

    let cert_obj = match g_obj.get("certificate") {
      Some(Object(m)) => m
      _ => abort("expected auto-issued certificate")
    }
    let cert_code = @academy_server.json_str(cert_obj, "certCode", "")
    assert_true(cert_code.has_prefix("CERT-"))

    // Login-free public verification endpoint (/api/public/certs/:code) — strict privacy isolation!
    let (pub_res, pub_body) = @http.get("\{base_url}/api/public/certs/\{cert_code}")
    assert_eq(pub_res.code, 200)
    let pub_cert = match parse_obj(pub_body.text()).get("certificate") {
      Some(Object(m)) => m
      _ => abort("missing public cert")
    }
    assert_eq(@academy_server.json_str(pub_cert, "certCode", ""), cert_code)
    assert_eq(@academy_server.json_str(pub_cert, "maskedHolderName", ""), "林*雨")
    assert_true(@academy_server.json_bool(pub_cert, "valid", false))
    // Must NOT leak sensitive internal fields
    assert_true(pub_cert.get("userId") is None)
    assert_true(pub_cert.get("holderName") is None)
    assert_true(pub_cert.get("score") is None)
    assert_true(pub_cert.get("attemptId") is None)
  })
}

///|
/// 4. Random rule-based paper assembly, force-submit on tab switch, after_deadline answer hiding,
///    XSS/formula import guard, and 60s one-time download short link.
async test "random exam, force-submit on tab switch, answer policy, security guards, and short links" {
  with_test_server(async fn(_app, base_url, _msgs, _badges) {
    let future_deadline = @plugin_kit.now_ms() + 3_600_000L
    // Admin creates a random-rule exam with forceSubmitOnSwitch=true (max=2) and answerPolicy=after_deadline
    let create_payload =
      "{\"title\":\"随机抽卷与防作弊专项测试\",\"mode\":\"random\",\"randomRules\":[{\"category\":\"信息安全\",\"qType\":\"single\",\"difficulty\":\"\",\"count\":2,\"scorePerQuestion\":25},{\"category\":\"效率协作\",\"qType\":\"judge\",\"difficulty\":\"\",\"count\":1,\"scorePerQuestion\":50}],\"shuffleOptions\":true,\"durationMinutes\":10,\"passScore\":50,\"maxAttempts\":2,\"maxTabSwitches\":2,\"forceSubmitOnSwitch\":true,\"answerPolicy\":\"after_deadline\",\"endAt\":\{future_deadline},\"certEnabled\":true}"
    let (ce_res, ce_body) = @http.post(
      "\{base_url}/api/exams",
      create_payload,
      headers=json_headers(token="dta_admin_token"),
    )
    assert_eq(ce_res.code, 201)
    let ex_id = match parse_obj(ce_body.text()).get("exam") {
      Some(Object(m)) => @academy_server.json_str(m, "id", "")
      _ => abort("missing created exam")
    }

    // Learner starts random exam -> gets 3 questions (2 single + 1 judge)
    let (st_res, st_body) = @http.post(
      "\{base_url}/api/exams/\{ex_id}/start",
      "",
      headers=json_headers(token="dta_learner_token"),
    )
    assert_eq(st_res.code, 201)
    let st_att = match parse_obj(st_body.text()).get("attempt") {
      Some(Object(m)) => m
      _ => abort("missing random attempt")
    }
    let att_id = @academy_server.json_str(st_att, "id", "")
    let paper = match st_att.get("paper") {
      Some(Array(a)) => a
      _ => abort("missing random paper")
    }
    assert_eq(paper.length(), 3)

    // 1st tab switch -> not forced yet; 2nd tab switch -> forceSubmitted = true!
    let (sw1, sw1_b) = @http.post(
      "\{base_url}/api/attempts/\{att_id}/tab-switch",
      "{}",
      headers=json_headers(token="dta_learner_token"),
    )
    assert_eq(sw1.code, 200)
    assert_false(@academy_server.json_bool(parse_obj(sw1_b.text()), "forceSubmitted", true))

    let (sw2, sw2_b) = @http.post(
      "\{base_url}/api/attempts/\{att_id}/tab-switch",
      "{}",
      headers=json_headers(token="dta_learner_token"),
    )
    assert_eq(sw2.code, 200)
    assert_true(@academy_server.json_bool(parse_obj(sw2_b.text()), "forceSubmitted", false))

    // Because answerPolicy == "after_deadline" and deadline is in future, learner cannot see answers/scores yet
    let (get_l, get_l_b) = @http.get(
      "\{base_url}/api/attempts/\{att_id}",
      headers=bearer_headers("dta_learner_token"),
    )
    assert_eq(get_l.code, 200)
    let l_att = match parse_obj(get_l_b.text()).get("attempt") {
      Some(Object(m)) => m
      _ => abort("missing attempt")
    }
    assert_false(@academy_server.json_bool(l_att, "answersRevealed", true))

    // Admin CAN see answers & scores immediately
    let (get_a, get_a_b) = @http.get(
      "\{base_url}/api/attempts/\{att_id}",
      headers=bearer_headers("dta_admin_token"),
    )
    assert_eq(get_a.code, 200)
    let a_att = match parse_obj(get_a_b.text()).get("attempt") {
      Some(Object(m)) => m
      _ => abort("missing attempt")
    }
    assert_true(@academy_server.json_bool(a_att, "answersRevealed", false))

    // XSS in question import is blocked (400)
    let (xss_res, _) = @http.post(
      "\{base_url}/api/questions/import",
      "{\"rows\":[{\"qType\":\"single\",\"stem\":\"<script>alert(1)</script>\",\"answer\":\"A\"}]}",
      headers=json_headers(token="dta_admin_token"),
    )
    assert_eq(xss_res.code, 400)

    // Formula injection (=cmd) is neutralized with leading apostrophe
    let (fm_res, _) = @http.post(
      "\{base_url}/api/questions/import",
      "{\"rows\":[{\"qType\":\"blank\",\"category\":\"公式测试\",\"stem\":\"=HYPERLINK(evil)\",\"answer\":\"safe\"}]}",
      headers=json_headers(token="dta_admin_token"),
    )
    assert_eq(fm_res.code, 200)
    let (_, q_list_b) = @http.get(
      "\{base_url}/api/questions?category=%E5%85%AC%E5%BC%8F%E6%B5%8B%E8%AF%95",
      headers=bearer_headers("dta_admin_token"),
    )
    assert_true(q_list_b.text().contains("'=HYPERLINK(evil)"))

    // 60s one-time export short link: 1st GET = 200, 2nd GET = 404
    let (exp_res, exp_body) = @http.post(
      "\{base_url}/api/exports",
      "{\"filename\":\"report.xlsx\",\"contentBase64\":\"UEsDBBQAAAAI\"}",
      headers=json_headers(token="dta_admin_token"),
    )
    assert_eq(exp_res.code, 200)
    let dl_url = @academy_server.json_str(parse_obj(exp_body.text()), "url", "")
    let (dl1, _) = @http.get("\{base_url}\{dl_url}")
    assert_eq(dl1.code, 200)
    let (dl2, _) = @http.get("\{base_url}\{dl_url}")
    assert_eq(dl2.code, 404)
  })
}

///|
/// 5. Attachment upload whitelist (blocks SVG/HTML XSS, allows PDF -> 60s one-time link),
///    instant objective exam pass -> auto certificate, and analytics dashboard.
async test "attachment whitelist guard, instant objective cert, and analytics" {
  with_test_server(async fn(_app, base_url, _msgs, _badges) {
    // 1. Blocked .svg upload -> 400
    let boundary = "----AcademyTestBoundary"
    let svg_body = "--\{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"evil.svg\"\r\nContent-Type: image/svg+xml\r\n\r\n<svg onload=alert(1)></svg>\r\n--\{boundary}--\r\n"
    let up_h : Map[@http.CaseInsensitiveString, String] = Map([])
    up_h[@http.CaseInsensitiveString("Authorization")] = "Bearer dta_admin_token"
    up_h[@http.CaseInsensitiveString("Content-Type")] = "multipart/form-data; boundary=\{boundary}"
    let (svg_res, _) = @http.post(
      "\{base_url}/api/courses/course-sec-101/attachments",
      svg_body,
      headers=up_h,
    )
    assert_eq(svg_res.code, 400)

    // 2. Valid PDF upload -> 201, then issue 60s one-time short link
    let pdf_body = "--\{boundary}\r\nContent-Disposition: form-data; name=\"chapterId\"\r\n\r\nch-sec-1\r\n--\{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"guide.pdf\"\r\nContent-Type: application/pdf\r\n\r\n%PDF-1.4\n1 0 obj <<>> endobj\n%%EOF\r\n--\{boundary}--\r\n"
    let (pdf_res, pdf_resp) = @http.post(
      "\{base_url}/api/courses/course-sec-101/attachments",
      pdf_body,
      headers=up_h,
    )
    assert_eq(pdf_res.code, 201)
    let att_id = match parse_obj(pdf_resp.text()).get("attachment") {
      Some(Object(m)) => @academy_server.json_str(m, "id", "")
      _ => abort("missing uploaded attachment")
    }
    let (lk_res, lk_body) = @http.post(
      "\{base_url}/api/courses/course-sec-101/attachments/\{att_id}/link",
      "{}",
      headers=json_headers(token="dta_learner_token"),
    )
    assert_eq(lk_res.code, 200)
    let dl_url = @academy_server.json_str(parse_obj(lk_body.text()), "url", "")
    let (f1, f1_b) = @http.get("\{base_url}\{dl_url}")
    assert_eq(f1.code, 200)
    assert_true(f1_b.text().has_prefix("%PDF-1.4"))
    let (f2, _) = @http.get("\{base_url}\{dl_url}")
    assert_eq(f2.code, 404)

    // 3. Learner takes open objective exam (exam-collab-fast) -> instant pass -> auto certificate!
    let (st_res, st_body) = @http.post(
      "\{base_url}/api/exams/exam-collab-fast/start",
      "",
      headers=json_headers(token="dta_learner_token"),
    )
    assert_eq(st_res.code, 201)
    let st_att = match parse_obj(st_body.text()).get("attempt") {
      Some(Object(m)) => m
      _ => abort("missing attempt")
    }
    let att_id2 = @academy_server.json_str(st_att, "id", "")
    // Find option keys matching the right answers by text (since shuffleOptions=true!)
    let paper = match st_att.get("paper") {
      Some(Array(a)) => a
      _ => abort("missing paper")
    }
    let ans_map : Map[String, Json] = Map([])
    for item in paper {
      if item is Object(qm) {
        let qid = @academy_server.json_str(qm, "questionId", "")
        let qt = @academy_server.json_str(qm, "qType", "")
        let opts = match qm.get("options") {
          Some(Array(a)) => a
          _ => []
        }
        if qid == "q-col-01" {
          for o in opts {
            if o is Object(om) && @academy_server.json_str(om, "text", "").contains("DRI") {
              ans_map[qid] = Json::string(@academy_server.json_str(om, "key", ""))
            }
          }
        } else if qid == "q-col-02" {
          let chosen : Array[Json] = []
          for o in opts {
            if o is Object(om) && !@academy_server.json_str(om, "text", "").contains("寒暄") {
              chosen.push(Json::string(@academy_server.json_str(om, "key", "")))
            }
          }
          ans_map[qid] = Json::array(chosen)
        } else if qid == "q-col-03" {
          ans_map[qid] = Json::string("T")
        } else if qid == "q-col-04" {
          ans_map[qid] = Json::string("可衡量")
        } else if qid == "q-col-05" || qt == "single" {
          for o in opts {
            if o is Object(om) && @academy_server.json_str(om, "text", "").contains("第一时间") {
              ans_map[qid] = Json::string(@academy_server.json_str(om, "key", ""))
            }
          }
        }
      }
    }
    let sub_payload : Map[String, Json] = Map([])
    sub_payload["answers"] = Json::object(ans_map)
    let (sub_res, sub_body) = @http.post(
      "\{base_url}/api/attempts/\{att_id2}/submit",
      Json::object(sub_payload).stringify(),
      headers=json_headers(token="dta_learner_token"),
    )
    assert_eq(sub_res.code, 200)
    let sub_obj = parse_obj(sub_body.text())
    let fin_att = match sub_obj.get("attempt") {
      Some(Object(m)) => m
      _ => abort("missing final attempt")
    }
    assert_eq(@academy_server.json_str(fin_att, "status", ""), "graded")
    assert_eq(@academy_server.json_double(fin_att, "totalScore", 0.0), 100.0)
    assert_true(@academy_server.json_bool(fin_att, "passed", false))
    let cert_obj = match sub_obj.get("certificate") {
      Some(Object(m)) => m
      _ => abort("missing instant cert")
    }
    assert_true(@academy_server.json_str(cert_obj, "certCode", "").has_prefix("CERT-"))

    // 4. Analytics dashboard returns passRate, scoreDistribution, topWrongQuestions, certificates
    let (an_res, an_body) = @http.get(
      "\{base_url}/api/analytics",
      headers=bearer_headers("dta_admin_token"),
    )
    assert_eq(an_res.code, 200)
    let an_obj = parse_obj(an_body.text())
    assert_true(an_obj.get("summary") is Some(_))
    assert_true(an_obj.get("scoreDistribution") is Some(_))
    assert_true(an_obj.get("certificates") is Some(_))
  })
}

///|
/// 6. Federated unified search (Contract §1.5):
///    - Course & exam hits with proper schema, open.key/query, and <=3 valid-tone tags
///    - Empty term returns empty entries
///    - Pagination via limit + cursor
///    - Strict visibility isolation: draft courses & draft exams hidden from normal learner, visible to admin
///    - Accept-Language zh/en tag localization & q fallback
async test "federated unified-search: hits, pagination, visibility isolation, and i18n tags" {
  with_test_server(async fn(_app, base_url, _msgs, _badges) {
    // Unauthenticated request -> 401
    let (unauth_res, _) = @http.get("\{base_url}/api/unified-search?term=安全")
    assert_eq(unauth_res.code, 401)

    // Empty term -> empty entries, isPaginated=false, cursor=null
    let (empty_res, empty_body) = @http.get(
      "\{base_url}/api/unified-search?term=&limit=10",
      headers=bearer_headers("dta_learner_token"),
    )
    assert_eq(empty_res.code, 200)
    let empty_obj = parse_obj(empty_body.text())
    let empty_entries = match empty_obj.get("entries") {
      Some(Array(a)) => a
      _ => abort("missing entries")
    }
    assert_eq(empty_entries.length(), 0)
    assert_false(@academy_server.json_bool(empty_obj, "isPaginated", true))
    assert_true(empty_obj.get("cursor") is Some(Null))

    // Admin creates a draft course and a draft exam with unique keyword "秘密演练"
    let (dc_res, _) = @http.post(
      "\{base_url}/api/courses",
      "{\"title\":\"秘密演练内部课程\",\"description\":\"仅供管理员草稿预览\",\"category\":\"内部专项\",\"status\":\"draft\",\"required\":true}",
      headers=json_headers(token="dta_admin_token"),
    )
    assert_eq(dc_res.code, 201)

    let (de_res, _) = @http.post(
      "\{base_url}/api/exams",
      "{\"title\":\"秘密演练草稿试卷\",\"description\":\"尚未发布的草稿考试\",\"category\":\"内部专项\",\"status\":\"draft\"}",
      headers=json_headers(token="dta_admin_token"),
    )
    assert_eq(de_res.code, 201)

    // Normal learner searches "秘密演练" -> MUST return 0 entries (draft isolation)
    let (l_draft_res, l_draft_body) = @http.get(
      "\{base_url}/api/unified-search?term=%E7%A7%98%E5%AF%86%E6%BC%94%E7%BB%83",
      headers=bearer_headers("dta_learner_token"),
    )
    assert_eq(l_draft_res.code, 200)
    let l_draft_entries = match parse_obj(l_draft_body.text()).get("entries") {
      Some(Array(a)) => a
      _ => abort("missing learner draft entries")
    }
    assert_eq(l_draft_entries.length(), 0)

    // Admin searches "秘密演练" -> sees both draft course and draft exam (2 entries)
    let (a_draft_res, a_draft_body) = @http.get(
      "\{base_url}/api/unified-search?term=%E7%A7%98%E5%AF%86%E6%BC%94%E7%BB%83",
      headers=bearer_headers("dta_admin_token"),
    )
    assert_eq(a_draft_res.code, 200)
    let a_draft_entries = match parse_obj(a_draft_body.text()).get("entries") {
      Some(Array(a)) => a
      _ => abort("missing admin draft entries")
    }
    assert_eq(a_draft_entries.length(), 2)

    // Normal learner searches "信息安全" -> hits both seeded course-sec-101 and exam-sec-cert
    let (hit_res, hit_body) = @http.get(
      "\{base_url}/api/unified-search?term=%E4%BF%A1%E6%81%AF%E5%AE%89%E5%85%A8&limit=10",
      headers=bearer_headers("dta_learner_token"),
    )
    assert_eq(hit_res.code, 200)
    let hit_obj = parse_obj(hit_body.text())
    let hit_entries = match hit_obj.get("entries") {
      Some(Array(a)) => a
      _ => abort("missing hit entries")
    }
    assert_eq(hit_entries.length(), 2)
    assert_false(@academy_server.json_bool(hit_obj, "isPaginated", true))
    assert_true(hit_obj.get("cursor") is Some(Null))

    let mut saw_course = false
    let mut saw_exam = false
    for item in hit_entries {
      let em = match item {
        Object(m) => m
        _ => abort("entry must be object")
      }
      let eid = @academy_server.json_str(em, "id", "")
      assert_true(eid != "")
      assert_true(@academy_server.json_str(em, "title", "") != "")
      assert_true(@academy_server.json_str(em, "desc", "") != "")
      assert_true(@academy_server.json_str(em, "activity", "") != "")
      assert_eq(@academy_server.json_str(em, "icon", "nonempty"), "")

      // Validate tags: <= 3 and tone strictly in allowed set
      let tags = match em.get("tags") {
        Some(Array(a)) => a
        _ => abort("missing tags")
      }
      assert_true(tags.length() >= 1 && tags.length() <= 3)
      for t in tags {
        let tm = match t {
          Object(m) => m
          _ => abort("tag must be object")
        }
        let tone = @academy_server.json_str(tm, "tone", "")
        assert_true(
          tone == "success" ||
          tone == "danger" ||
          tone == "warning" ||
          tone == "info" ||
          tone == "muted",
        )
      }

      // Validate open payload
      let open_m = match em.get("open") {
        Some(Object(m)) => m
        _ => abort("missing open")
      }
      assert_eq(@academy_server.json_str(open_m, "key", ""), "home")
      let q_m = match open_m.get("query") {
        Some(Object(m)) => m
        _ => abort("missing open.query")
      }
      let tab_val = @academy_server.json_str(q_m, "tab", "")
      if tab_val == "courses" {
        saw_course = true
        assert_eq(@academy_server.json_str(q_m, "courseId", ""), "course-sec-101")
      } else if tab_val == "exams" {
        saw_exam = true
        assert_eq(@academy_server.json_str(q_m, "examId", ""), "exam-sec-cert")
      } else {
        abort("unexpected open.query.tab: \{tab_val}")
      }
    }
    assert_true(saw_course)
    assert_true(saw_exam)

    // Pagination test: limit=1, cursor=0 -> 1 entry, isPaginated=true, cursor="1"; then cursor=1 -> 1 entry, isPaginated=false
    let (p1_res, p1_body) = @http.get(
      "\{base_url}/api/unified-search?term=%E4%BF%A1%E6%81%AF%E5%AE%89%E5%85%A8&limit=1&cursor=0",
      headers=bearer_headers("dta_learner_token"),
    )
    assert_eq(p1_res.code, 200)
    let p1_obj = parse_obj(p1_body.text())
    let p1_entries = match p1_obj.get("entries") {
      Some(Array(a)) => a
      _ => abort("missing p1 entries")
    }
    assert_eq(p1_entries.length(), 1)
    assert_true(@academy_server.json_bool(p1_obj, "isPaginated", false))
    assert_eq(@academy_server.json_str(p1_obj, "cursor", ""), "1")

    let (p2_res, p2_body) = @http.get(
      "\{base_url}/api/unified-search?term=%E4%BF%A1%E6%81%AF%E5%AE%89%E5%85%A8&limit=1&cursor=1",
      headers=bearer_headers("dta_learner_token"),
    )
    assert_eq(p2_res.code, 200)
    let p2_obj = parse_obj(p2_body.text())
    let p2_entries = match p2_obj.get("entries") {
      Some(Array(a)) => a
      _ => abort("missing p2 entries")
    }
    assert_eq(p2_entries.length(), 1)
    assert_false(@academy_server.json_bool(p2_obj, "isPaginated", true))
    assert_true(p2_obj.get("cursor") is Some(Null))

    // Accept-Language: en-US + fallback query param `q`
    let en_h = bearer_headers("dta_learner_token")
    en_h[@http.CaseInsensitiveString("Accept-Language")] = "en-US,en;q=0.9"
    let (en_res, en_body) = @http.get(
      "\{base_url}/api/unified-search?q=%E9%AB%98%E6%95%88%E5%8D%8F%E4%BD%9C",
      headers=en_h,
    )
    assert_eq(en_res.code, 200)
    let en_text = en_body.text()
    assert_true(en_text.contains("\"Course\"") || en_text.contains("\"Exam\""))
  })
}
