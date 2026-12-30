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
fn test_admin() -> @recruiting_server.AuthUser {
  {
    userid: 1,
    nickname: "HR管理员",
    email: "hr@dootask.local",
    avatar: "",
    is_admin: true,
    token: "dta_admin_token",
  }
}

///|
fn test_owner() -> @recruiting_server.AuthUser {
  {
    userid: 10,
    nickname: "技术负责人",
    email: "owner@dootask.local",
    avatar: "",
    is_admin: false,
    token: "dta_owner_token",
  }
}

///|
fn test_interviewer() -> @recruiting_server.AuthUser {
  {
    userid: 20,
    nickname: "一线面试官",
    email: "iv@dootask.local",
    avatar: "",
    is_admin: false,
    token: "dta_interviewer_token",
  }
}

///|
fn test_stranger() -> @recruiting_server.AuthUser {
  {
    userid: 99,
    nickname: "无关成员",
    email: "stranger@dootask.local",
    avatar: "",
    is_admin: false,
    token: "dta_stranger_token",
  }
}

///|
fn install_test_hooks(
  app : @recruiting_server.AppState,
  sent : Array[(Int32, String)],
  badges : Array[(Int32, Int32)],
) -> Unit {
  app.set_auth_hook(
    Some(tok => {
      if tok == "dta_admin_token" {
        Some(test_admin())
      } else if tok == "dta_owner_token" {
        Some(test_owner())
      } else if tok == "dta_interviewer_token" {
        Some(test_interviewer())
      } else if tok == "dta_stranger_token" {
        Some(test_stranger())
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
    Some((uid, cnt) => {
      badges.push((uid, cnt))
    }),
  )
  app.set_departments_hook(
    Some(_ => [
      { id: 10, name: "研发中心", parent_id: 0, level: 0 },
      { id: 20, name: "产品与设计部", parent_id: 0, level: 0 },
    ]),
  )
}

///|
async fn with_test_server(
  skip_seed~ : Bool = false,
  run : async (
    @recruiting_server.AppState,
    String,
    Array[(Int32, String)],
    Array[(Int32, Int32)],
  ) -> Unit,
) -> Unit {
  let tmp = @fs.tmpdir(prefix="recruiting_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })

  let sdir = "\{tmp}/public"
  let udir = "\{tmp}/uploads"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir("\{sdir}/assets", permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(udir, permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file(
    "\{sdir}/index.html",
    "<!doctype html><html><body>Recruiting SPA</body></html>",
  )
  @fs.write_file("\{sdir}/assets/app.js", "console.log('recruiting');")

  let config : @recruiting_server.AppConfig = {
    db_path: "\{tmp}/recruiting.db",
    uploads_dir: udir,
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "recruiting",
    app_secret: "",
    admin_user_ids: [1],
    skip_seed,
    dev_bypass_auth: false,
  }
  let app = @recruiting_server.AppState::init(config)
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
test "domain utilities: slugify, summarize markdown, average score, email validation, sample PDF" {
  assert_eq(
    @recruiting_server.slugify_title("Senior Full-Stack Engineer", "abc123"),
    "senior-full-stack-engineer",
  )
  assert_eq(
    @recruiting_server.slugify_title("高级全栈工程师", "A1B2C3"),
    "job-a1b2c3",
  )
  assert_eq(@recruiting_server.sanitize_slug("  Hello___World!! "), "hello-world")
  assert_eq(@recruiting_server.compute_avg_score(5, 4, 5), 4.7)
  assert_eq(@recruiting_server.compute_avg_score(4, 4, 4), 4.0)
  assert_true(@recruiting_server.is_valid_email("alice@example.com"))
  assert_true(!@recruiting_server.is_valid_email("not-an-email"))
  assert_true(!@recruiting_server.is_valid_email("a b@example.com"))
  let summary = @recruiting_server.summarize_markdown(
    "### 岗位职责\n- 负责 **React 19** 架构设计",
  )
  assert_true(summary.contains("岗位职责"))
  assert_true(summary.contains("React 19"))
  let pdf = @recruiting_server.build_sample_pdf_bytes("Test Resume", "Engineer")
  assert_true(pdf.length() > 100)
  assert_eq(pdf[0], b'%')
  assert_eq(pdf[1], b'P')
  assert_eq(pdf[2], b'D')
  assert_eq(pdf[3], b'F')
  assert_eq(pdf[4], b'-')
}

///|
async test "seed idempotency, SQLite WAL mode, and RECRUITING_SKIP_SEED=true empty start" {
  let tmp = @fs.tmpdir(prefix="recruiting_seed_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })
  let db_path = "\{tmp}/recruiting.db"
  let udir = "\{tmp}/uploads"

  // First open seeds 3 open jobs and 6 cross-stage candidates
  let s1 = @recruiting_server.Store::open(
    db_path,
    uploads_dir=udir,
    skip_seed=false,
  )
  assert_eq(s1.journal_mode().to_lower(), "wal")
  assert_eq(s1.count_jobs(), 3)
  let jobs = s1.list_jobs()
  assert_eq(jobs.length(), 3)
  for j in jobs {
    assert_eq(j.status, "open")
  }
  let (cands, sc) = s1.list_candidates_for_user(test_admin())
  assert_eq(cands.length(), 6)
  assert_eq(sc.new_count, 1)
  assert_eq(sc.screening, 1)
  assert_eq(sc.interview_1, 1)
  assert_eq(sc.interview_2, 1)
  assert_eq(sc.offer, 1)
  assert_eq(sc.hired, 1)
  s1.close()

  // Reopen must remain idempotent (still 3 jobs, 6 candidates)
  let s2 = @recruiting_server.Store::open(
    db_path,
    uploads_dir=udir,
    skip_seed=false,
  )
  assert_eq(s2.count_jobs(), 3)
  let (cands2, _) = s2.list_candidates_for_user(test_admin())
  assert_eq(cands2.length(), 6)
  s2.close()

  // Empty DB with skip_seed=true starts empty
  let s3 = @recruiting_server.Store::open(
    "\{tmp}/empty.db",
    uploads_dir=udir,
    skip_seed=true,
  )
  assert_eq(s3.count_jobs(), 0)
  let (cands3, _) = s3.list_candidates_for_user(test_admin())
  assert_eq(cands3.length(), 0)
  s3.close()
}

///|
async test "strict HTTP 401 enforcement on all internal /api/* endpoints without valid Bearer token" {
  with_test_server(skip_seed=false, (_, base_url, _, _) => {
    // Health endpoint is public 200
    let (r_health, b_health) = @http.get("\{base_url}/api/health")
    assert_eq(r_health.code, 200)
    assert_eq(
      @recruiting_server.json_str(parse_obj(b_health.text()), "engine", ""),
      "moonbit-native",
    )

    // Unauthenticated GET endpoints -> 401
    let get_paths = [
      "/api/me", "/api/dootask/departments", "/api/jobs", "/api/candidates",
      "/api/analytics",
    ]
    for p in get_paths {
      let (r, _) = @http.get("\{base_url}\{p}")
      assert_eq(r.code, 401)
    }

    // Unauthenticated POST endpoints -> 401
    let (r_sign, _) = @http.post(
      "\{base_url}/api/downloads/sign",
      "{\"fileId\":\"upl_demo_resume_001\"}",
      headers=json_headers(),
    )
    assert_eq(r_sign.code, 401)

    let (r_exp, _) = @http.post(
      "\{base_url}/api/exports",
      "{\"filename\":\"a.xlsx\",\"contentBase64\":\"UEs=\"}",
      headers=json_headers(),
    )
    assert_eq(r_exp.code, 401)

    let (r_aexp, _) = @http.post(
      "\{base_url}/api/analytics/export",
      "{}",
      headers=json_headers(),
    )
    assert_eq(r_aexp.code, 401)

    // Invalid Bearer token -> 401
    let (r_bad, _) = @http.get(
      "\{base_url}/api/me",
      headers=bearer_headers("invalid_garbage_token"),
    )
    assert_eq(r_bad.code, 401)
  })
}

///|
async test "public portal sanitization, multipart upload security (400 on dangerous/disguised files), 60s one-time short links (2nd GET 404), interviews & scorecards" {
  with_test_server(skip_seed=true, (_, base_url, sent, badges) => {
    // 1. Owner creates a public open job
    let create_job_body =
      #|{"title":"后端架构师","slug":"backend-architect","departmentName":"研发中心","location":"上海","salaryRange":"35K-55K","employmentType":"full_time","headcount":2,"descriptionMd":"### 职位说明\n负责高并发架构","interviewers":[{"userid":20,"nickname":"一线面试官"}],"status":"open","publicEnabled":true}
    let (r_cj, b_cj) = @http.post(
      "\{base_url}/api/jobs",
      create_job_body,
      headers=json_headers(token="dta_owner_token"),
    )
    assert_eq(r_cj.code, 201)
    let job_obj = match parse_obj(b_cj.text()).get("job") {
      Some(Object(m)) => m
      _ => abort("missing job")
    }
    let job_id = @recruiting_server.json_str(job_obj, "id", "")
    assert_eq(@recruiting_server.json_str(job_obj, "slug", ""), "backend-architect")

    // 2. Public list & detail return ONLY sanitized fields (no ownerId, interviewers, createdBy, id)
    let (r_pl, b_pl) = @http.get("\{base_url}/api/public/jobs")
    assert_eq(r_pl.code, 200)
    let pl_items = match parse_obj(b_pl.text()).get("items") {
      Some(Array(arr)) => arr
      _ => abort("missing items")
    }
    assert_eq(pl_items.length(), 1)
    let first_pub = match pl_items[0] {
      Object(m) => m
      _ => abort("invalid pub item")
    }
    assert_eq(@recruiting_server.json_str(first_pub, "slug", ""), "backend-architect")
    assert_true(first_pub.get("ownerId") is None)
    assert_true(first_pub.get("interviewers") is None)
    assert_true(first_pub.get("createdBy") is None)
    assert_true(first_pub.get("id") is None)

    let (r_pd, b_pd) = @http.get("\{base_url}/api/public/jobs/backend-architect")
    assert_eq(r_pd.code, 200)
    let pd_job = match parse_obj(b_pd.text()).get("job") {
      Some(Object(m)) => m
      _ => abort("missing public job detail")
    }
    assert_true(pd_job.get("ownerId") is None)
    assert_true(
      @recruiting_server.json_str(pd_job, "descriptionMd", "").contains("高并发架构"),
    )

    // 3. Dangerous & disguised multipart resume uploads MUST ALL return HTTP 400
    let bad_uploads : Array[(String, String, Bytes)] = [
      ("vector.svg", "image/svg+xml", @utf8.encode("<svg onload='alert(1)'></svg>")),
      ("xss.html", "text/html", @utf8.encode("<html><script>alert(1)</script></html>")),
      ("evil.js", "application/javascript", @utf8.encode("alert(1)")),
      ("shell.php", "application/x-httpd-php", @utf8.encode("<?php system($_GET['c']); ?>")),
      ("malware.exe", "application/octet-stream", Bytes::from_array([b'M', b'Z', b'\x90', b'\x00'])),
      ("run.sh", "application/x-sh", @utf8.encode("#!/bin/sh\nrm -rf /")),
      ("disguised-svg.pdf", "application/pdf", @utf8.encode("<svg onload=alert(1)>")),
      ("script-header.pdf", "application/pdf", @utf8.encode("%PDF-1.4\n<script>alert(1)</script>")),
      ("not-a-real.pdf", "application/pdf", @utf8.encode("plain text pretending to be pdf")),
      ("empty.pdf", "application/pdf", Bytes::from_array([])),
    ]
    let boundary = "----RecruitingTestBoundary98765"
    for item in bad_uploads {
      let (fname, mime, bytes) = item
      let body = build_multipart_body(
        boundary,
        [("name", "攻击者"), ("email", "evil@example.com")],
        file_part=("resume", fname, mime, bytes),
      )
      let (r_bad, _) = @http.post(
        "\{base_url}/api/public/jobs/backend-architect/apply",
        body,
        headers=multipart_headers(boundary),
      )
      assert_eq(r_bad.code, 400)
    }

    // 4. Valid PDF multipart application -> HTTP 201 + sanitized receipt + bot card notice
    let pdf_bytes = @recruiting_server.build_sample_pdf_bytes(
      "Zhang Wei Resume",
      "Backend Architect",
    )
    let good_body = build_multipart_body(
      boundary,
      [
        ("name", "张伟"),
        ("phone", "13800138000"),
        ("email", "zhangwei@example.com"),
        ("expectedSalary", "42K"),
        ("intro", "8年分布式后端开发经验"),
      ],
      file_part=("resume", "张伟简历.pdf", "application/pdf", pdf_bytes),
    )
    let (r_ok, b_ok) = @http.post(
      "\{base_url}/api/public/jobs/backend-architect/apply",
      good_body,
      headers=multipart_headers(boundary),
    )
    assert_eq(r_ok.code, 201)
    let receipt = parse_obj(b_ok.text())
    assert_true(
      @recruiting_server.json_str(receipt, "applicationCode", "").has_prefix("RC-"),
    )
    assert_eq(@recruiting_server.json_str(receipt, "jobSlug", ""), "backend-architect")
    assert_true(receipt.get("candidate") is None)
    assert_true(receipt.get("id") is None)
    assert_true(receipt.get("resumeFileId") is None)

    // Verify bot notification sent to job owner (userid=10) with .open-micro-app deep link
    assert_eq(sent.length(), 1)
    let (n_uid, n_text) = sent[0]
    assert_eq(n_uid, 10)
    assert_true(n_text.contains("class=\"open-micro-app\""))
    assert_true(n_text.contains("candidateId"))
    assert_true(badges.length() >= 1)

    // 5. Internal list & permission checks: owner & interviewer allowed, stranger -> 403
    let (r_lc, b_lc) = @http.get(
      "\{base_url}/api/candidates",
      headers=bearer_headers("dta_owner_token"),
    )
    assert_eq(r_lc.code, 200)
    let cands = match parse_obj(b_lc.text()).get("items") {
      Some(Array(arr)) => arr
      _ => abort("missing items")
    }
    assert_eq(cands.length(), 1)
    let c0 = match cands[0] {
      Object(m) => m
      _ => abort("invalid candidate")
    }
    let cand_id = @recruiting_server.json_str(c0, "id", "")
    let resume_file_id = @recruiting_server.json_str(c0, "resumeFileId", "")
    assert_true(resume_file_id.has_prefix("upl_"))

    let (r_sg, _) = @http.get(
      "\{base_url}/api/candidates/\{cand_id}",
      headers=bearer_headers("dta_stranger_token"),
    )
    assert_eq(r_sg.code, 403)

    let (r_sdj, _) = @http.request(
      "\{base_url}/api/jobs/\{job_id}",
      @http.Delete,
      bearer_headers("dta_stranger_token"),
      "",
    )
    assert_eq(r_sdj.code, 403)

    // 6. 60s one-time signed download link: stranger -> 403, interviewer -> 200, 1st GET -> 200 inline PDF with nosniff + sandbox CSP, 2nd GET -> 404
    let (r_ssign, _) = @http.post(
      "\{base_url}/api/downloads/sign",
      "{\"fileId\":\"\{resume_file_id}\",\"inline\":true}",
      headers=json_headers(token="dta_stranger_token"),
    )
    assert_eq(r_ssign.code, 403)

    let (r_isign, b_isign) = @http.post(
      "\{base_url}/api/downloads/sign",
      "{\"fileId\":\"\{resume_file_id}\",\"inline\":true}",
      headers=json_headers(token="dta_interviewer_token"),
    )
    assert_eq(r_isign.code, 200)
    let dl_url = @recruiting_server.json_str(parse_obj(b_isign.text()), "url", "")
    assert_true(dl_url.has_prefix("/apps/recruiting/api/downloads/"))

    let (r_dl1, b_dl1) = @http.get("\{base_url}\{dl_url}")
    assert_eq(r_dl1.code, 200)
    assert_eq(r_dl1.headers.get("content-type").unwrap_or(""), "application/pdf")
    assert_true(
      r_dl1.headers.get("content-disposition").unwrap_or("").contains("inline"),
    )
    assert_eq(r_dl1.headers.get("x-content-type-options").unwrap_or(""), "nosniff")
    assert_true(
      r_dl1.headers
        .get("content-security-policy")
        .unwrap_or("")
        .contains("sandbox"),
    )
    let dl_bytes = b_dl1.binary()
    assert_eq(dl_bytes[0], b'%')
    assert_eq(dl_bytes[1], b'P')

    // Second GET of same one-time short link MUST return 404
    let (r_dl2, _) = @http.get("\{base_url}\{dl_url}")
    assert_eq(r_dl2.code, 404)

    // 7. Internal resume upload with valid .docx succeeds, disguised .svg fails 400
    let docx_bytes = Bytes::from_array([b'P', b'K', b'\x03', b'\x04', b'd', b'o', b'c', b'x'])
    let docx_body = build_multipart_body(
      boundary,
      [],
      file_part=(
        "resume",
        "更新简历.docx",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        docx_bytes,
      ),
    )
    let (r_up_ok, b_up_ok) = @http.post(
      "\{base_url}/api/candidates/\{cand_id}/resume",
      docx_body,
      headers=multipart_headers(boundary, token="dta_owner_token"),
    )
    assert_eq(r_up_ok.code, 200)
    let up_cand = match parse_obj(b_up_ok.text()).get("candidate") {
      Some(Object(m)) => m
      _ => abort("missing candidate")
    }
    assert_eq(@recruiting_server.json_str(up_cand, "resumeFileName", ""), "更新简历.docx")

    // 8. Schedule interview -> auto stage advance to interview_1 + notifies interviewer (20)
    let iv_body =
      #|{"roundName":"技术一面","scheduledAt":"2026-12-26 15:00","locationOrLink":"https://meet.dootask.com/room-1","interviewers":[{"userid":20,"nickname":"一线面试官"}]}
    let (r_iv, b_iv) = @http.post(
      "\{base_url}/api/candidates/\{cand_id}/interviews",
      iv_body,
      headers=json_headers(token="dta_owner_token"),
    )
    assert_eq(r_iv.code, 201)
    let iv_resp = parse_obj(b_iv.text())
    let iv_id = match iv_resp.get("interview") {
      Some(Object(m)) => @recruiting_server.json_str(m, "id", "")
      _ => abort("missing interview")
    }
    let cand_after_iv = match iv_resp.get("candidate") {
      Some(Object(m)) => m
      _ => abort("missing candidate")
    }
    assert_eq(@recruiting_server.json_str(cand_after_iv, "stage", ""), "interview_1")
    let mut found_iv_notice = false
    for pair in sent {
      let (uid, txt) = pair
      if uid == 20 && txt.contains("技术一面") && txt.contains("open-micro-app") {
        found_iv_notice = true
      }
    }
    assert_true(found_iv_notice)

    // 9. Interviewer submits structured evaluation -> avgScore 4.7, interview auto-completed, owner notified
    let eval_body =
      "{\"interviewId\":\"\{iv_id}\",\"scoreSkill\":5,\"scoreCommunication\":4,\"scoreCulture\":5,\"recommendation\":\"strong_yes\",\"comment\":\"分布式架构功底深厚，强烈推荐发 Offer\"}"
    let (r_ev, b_ev) = @http.post(
      "\{base_url}/api/candidates/\{cand_id}/evaluations",
      eval_body,
      headers=json_headers(token="dta_interviewer_token"),
    )
    assert_eq(r_ev.code, 201)
    let ev_resp = parse_obj(b_ev.text())
    let cand_after_ev = match ev_resp.get("candidate") {
      Some(Object(m)) => m
      _ => abort("missing candidate")
    }
    assert_eq(
      @recruiting_server.json_str(cand_after_ev, "latestRecommendation", ""),
      "strong_yes",
    )
    let ivs_after_ev = match cand_after_ev.get("interviews") {
      Some(Array(arr)) => arr
      _ => abort("missing interviews")
    }
    let first_iv = match ivs_after_ev[0] {
      Object(m) => m
      _ => abort("invalid interview")
    }
    assert_eq(@recruiting_server.json_str(first_iv, "status", ""), "completed")

    // 10. Advance candidate stage to offer & update interview notes
    let (r_stage, b_stage) = @http.request(
      "\{base_url}/api/candidates/\{cand_id}",
      @http.Patch,
      json_headers(token="dta_owner_token"),
      "{\"stage\":\"offer\",\"notes\":\"已确认薪资包\"}",
    )
    assert_eq(r_stage.code, 200)
    let offer_cand = match parse_obj(b_stage.text()).get("candidate") {
      Some(Object(m)) => m
      _ => abort("missing candidate")
    }
    assert_eq(@recruiting_server.json_str(offer_cand, "stage", ""), "offer")
    assert_eq(@recruiting_server.json_str(offer_cand, "notes", ""), "已确认薪资包")

    let (r_uiv, b_uiv) = @http.request(
      "\{base_url}/api/interviews/\{iv_id}",
      @http.Patch,
      json_headers(token="dta_owner_token"),
      "{\"notes\":\"已归档面试记录\"}",
    )
    assert_eq(r_uiv.code, 200)
    let uiv_obj = match parse_obj(b_uiv.text()).get("interview") {
      Some(Object(m)) => m
      _ => abort("missing interview")
    }
    assert_eq(@recruiting_server.json_str(uiv_obj, "notes", ""), "已归档面试记录")
  })
}

///|
async test "analytics KPI/funnel, SheetJS base64 /api/exports + CSV export, job CRUD, prefixed /apps/recruiting/api, and static SPA security" {
  with_test_server(skip_seed=false, (_, base_url, _, _) => {
    // 1. Prefixed /apps/recruiting/api/me & /api/dootask/departments
    let (r_me, b_me) = @http.get(
      "\{base_url}/apps/recruiting/api/me",
      headers=bearer_headers("dta_admin_token"),
    )
    assert_eq(r_me.code, 200)
    let me_obj = parse_obj(b_me.text())
    assert_eq(@recruiting_server.json_int(me_obj, "pendingNewCount", -1), 1)
    assert_eq(@recruiting_server.json_str(me_obj, "version", ""), "0.1.3")

    let (r_dept, b_dept) = @http.get(
      "\{base_url}/api/dootask/departments",
      headers=bearer_headers("dta_admin_token"),
    )
    assert_eq(r_dept.code, 200)
    let dept_items = match parse_obj(b_dept.text()).get("items") {
      Some(Array(arr)) => arr
      _ => abort("missing departments")
    }
    assert_eq(dept_items.length(), 2)

    // 2. Analytics KPI, 6-step funnel, jobProgress (3 jobs), sourceDistribution
    let (r_an, b_an) = @http.get(
      "\{base_url}/api/analytics",
      headers=bearer_headers("dta_admin_token"),
    )
    assert_eq(r_an.code, 200)
    let an_obj = parse_obj(b_an.text())
    let kpi = match an_obj.get("kpi") {
      Some(Object(m)) => m
      _ => abort("missing kpi")
    }
    assert_eq(@recruiting_server.json_int(kpi, "openJobs", 0), 3)
    assert_eq(@recruiting_server.json_int(kpi, "totalCandidates", 0), 6)
    assert_eq(@recruiting_server.json_int(kpi, "hiredCount", 0), 1)
    assert_eq(@recruiting_server.json_int(kpi, "offerCount", 0), 1)
    let funnel = match an_obj.get("funnel") {
      Some(Array(arr)) => arr
      _ => abort("missing funnel")
    }
    assert_eq(funnel.length(), 6)
    let job_prog = match an_obj.get("jobProgress") {
      Some(Array(arr)) => arr
      _ => abort("missing jobProgress")
    }
    assert_eq(job_prog.length(), 3)

    // 3. POST /api/exports with SheetJS base64 .xlsx payload -> one-time short link (2nd GET 404)
    let fake_xlsx_b64 = @plugin_kit.base64_encode(
      Bytes::from_array([b'P', b'K', b'\x03', b'\x04', b'\x14', b'\x00']),
    )
    let (r_ex, b_ex) = @http.post(
      "\{base_url}/api/exports",
      "{\"filename\":\"recruiting-report-2026-12-25.xlsx\",\"contentBase64\":\"\{fake_xlsx_b64}\",\"count\":6}",
      headers=json_headers(token="dta_admin_token"),
    )
    assert_eq(r_ex.code, 200)
    let ex_obj = parse_obj(b_ex.text())
    let ex_url = @recruiting_server.json_str(ex_obj, "url", "")
    assert_true(ex_url.has_prefix("/apps/recruiting/api/downloads/"))
    assert_eq(@recruiting_server.json_str(ex_obj, "format", ""), "xlsx")

    let (r_xdl1, b_xdl1) = @http.get("\{base_url}\{ex_url}")
    assert_eq(r_xdl1.code, 200)
    assert_eq(
      r_xdl1.headers.get("content-type").unwrap_or(""),
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
    let xbytes = b_xdl1.binary()
    assert_eq(xbytes[0], b'P')
    assert_eq(xbytes[1], b'K')
    let (r_xdl2, _) = @http.get("\{base_url}\{ex_url}")
    assert_eq(r_xdl2.code, 404)

    // 4. POST /api/analytics/export?format=csv (CSV compatibility) -> one-time short link
    let (r_csv, b_csv) = @http.post(
      "\{base_url}/api/analytics/export?format=csv",
      "",
      headers=bearer_headers("dta_admin_token"),
    )
    assert_eq(r_csv.code, 200)
    let csv_obj = parse_obj(b_csv.text())
    assert_eq(@recruiting_server.json_str(csv_obj, "format", ""), "csv")
    let csv_url = @recruiting_server.json_str(csv_obj, "url", "")
    let (r_cdl1, b_cdl1) = @http.get("\{base_url}\{csv_url}")
    assert_eq(r_cdl1.code, 200)
    let csv_text = b_cdl1.text()
    assert_true(csv_text.contains("投递编号,姓名,应聘职位"))
    assert_true(csv_text.contains("林晨"))
    let (r_cdl2, _) = @http.get("\{base_url}\{csv_url}")
    assert_eq(r_cdl2.code, 404)

    // 5. Job PATCH & DELETE + Candidate create & delete
    let (r_pj, b_pj) = @http.request(
      "\{base_url}/api/jobs/job_demo_001",
      @http.Patch,
      json_headers(token="dta_admin_token"),
      "{\"status\":\"paused\",\"headcount\":5}",
    )
    assert_eq(r_pj.code, 200)
    let pj = match parse_obj(b_pj.text()).get("job") {
      Some(Object(m)) => m
      _ => abort("missing job")
    }
    assert_eq(@recruiting_server.json_str(pj, "status", ""), "paused")
    assert_eq(@recruiting_server.json_int(pj, "headcount", 0), 5)

    // Paused job must NOT be accessible on public portal
    let (r_pub_paused, _) = @http.get(
      "\{base_url}/api/public/jobs/senior-fullstack-engineer",
    )
    assert_eq(r_pub_paused.code, 404)

    // Create & delete internal candidate
    let (r_cc, b_cc) = @http.post(
      "\{base_url}/api/candidates",
      "{\"jobId\":\"job_demo_002\",\"name\":\"测试候选人\",\"phone\":\"13900001111\",\"source\":\"direct\"}",
      headers=json_headers(token="dta_admin_token"),
    )
    assert_eq(r_cc.code, 201)
    let new_cid = match parse_obj(b_cc.text()).get("candidate") {
      Some(Object(m)) => @recruiting_server.json_str(m, "id", "")
      _ => abort("missing candidate")
    }
    let (r_dc, _) = @http.request(
      "\{base_url}/api/candidates/\{new_cid}",
      @http.Delete,
      bearer_headers("dta_admin_token"),
      "",
    )
    assert_eq(r_dc.code, 200)

    // Delete job
    let (r_dj, _) = @http.request(
      "\{base_url}/api/jobs/job_demo_003",
      @http.Delete,
      bearer_headers("dta_admin_token"),
      "",
    )
    assert_eq(r_dj.code, 200)

    // 6. Static SPA fallback, missing /assets/* -> 404, path traversal -> 400
    let (r_spa1, b_spa1) = @http.get("\{base_url}/careers")
    assert_eq(r_spa1.code, 200)
    assert_true(b_spa1.text().contains("Recruiting SPA"))

    let (r_spa2, b_spa2) = @http.get("\{base_url}/j/product-manager")
    assert_eq(r_spa2.code, 200)
    assert_true(b_spa2.text().contains("Recruiting SPA"))

    let (r_aok, _) = @http.get("\{base_url}/assets/app.js")
    assert_eq(r_aok.code, 200)

    let (r_amiss, _) = @http.get("\{base_url}/assets/does-not-exist.js")
    assert_eq(r_amiss.code, 404)

    let (r_trav, _) = @http.get("\{base_url}/assets/%2e%2e/secret.txt")
    assert_eq(r_trav.code, 400)
  })
}

///|
fn is_allowed_search_tone(tone : String) -> Bool {
  match tone {
    "success" | "danger" | "warning" | "info" | "muted" => true
    _ => false
  }
}

///|
fn validate_unified_entry(entry : Map[String, Json]) -> Unit raise {
  assert_true(@recruiting_server.json_str(entry, "id", "") != "")
  assert_true(@recruiting_server.json_str(entry, "title", "") != "")
  assert_eq(@recruiting_server.json_str(entry, "icon", "bad"), "")
  assert_true(@recruiting_server.json_str(entry, "activity", "") != "")
  match entry.get("tags") {
    Some(Array(tags)) => {
      assert_true(tags.length() <= 3)
      for t in tags {
        match t {
          Object(tm) => {
            assert_true(@recruiting_server.json_str(tm, "name", "") != "")
            assert_true(
              is_allowed_search_tone(
                @recruiting_server.json_str(tm, "tone", ""),
              ),
            )
          }
          _ => abort("tag must be object")
        }
      }
    }
    _ => abort("missing tags array")
  }
  match entry.get("open") {
    Some(Object(om)) => {
      assert_eq(@recruiting_server.json_str(om, "key", ""), "home")
      match om.get("query") {
        Some(Object(qm)) =>
          for _, v in qm {
            match v {
              String(_) | Number(_) | True | False => ()
              _ => abort("open.query must contain only flat primitives")
            }
          }
        _ => abort("missing open.query object")
      }
    }
    _ => abort("missing open object")
  }
}

///|
async test "unified search: auth, empty term, jobs + candidates hits, pagination, language tags, and strict candidate permission isolation" {
  with_test_server(skip_seed=false, (_, base_url, _, _) => {
    // 1. Unauthenticated -> 401
    let (r_unauth, _) = @http.get(
      "\{base_url}/api/unified-search?term=%E4%BA%A7%E5%93%81",
    )
    assert_eq(r_unauth.code, 401)

    // 2. Empty term -> empty entries, isPaginated=false, cursor=null
    let (r_empty, b_empty) = @http.get(
      "\{base_url}/api/unified-search?term=%20%20%20",
      headers=bearer_headers("dta_admin_token"),
    )
    assert_eq(r_empty.code, 200)
    let empty_obj = parse_obj(b_empty.text())
    match empty_obj.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("missing entries")
    }
    assert_eq(@recruiting_server.json_bool(empty_obj, "isPaginated", true), false)
    assert_true(empty_obj.get("cursor") is Some(Null))

    // 3. Admin searches "全栈" -> hits both job ("高级全栈工程师") and candidates ("林晨", "陆明轩", "顾承泽")
    let (r_zh, b_zh) = @http.get(
      "\{base_url}/apps/recruiting/api/unified-search?term=%E5%85%A8%E6%A0%88&limit=10",
      headers=bearer_headers("dta_admin_token"),
    )
    assert_eq(r_zh.code, 200)
    let zh_obj = parse_obj(b_zh.text())
    let zh_entries = match zh_obj.get("entries") {
      Some(Array(arr)) => arr
      _ => abort("missing entries")
    }
    assert_true(zh_entries.length() >= 4)
    let mut saw_job = false
    let mut saw_cand = false
    for item in zh_entries {
      match item {
        Object(em) => {
          validate_unified_entry(em)
          let id = @recruiting_server.json_str(em, "id", "")
          if id == "job_demo_001" {
            saw_job = true
            match em.get("open") {
              Some(Object(om)) =>
                match om.get("query") {
                  Some(Object(qm)) => {
                    assert_eq(@recruiting_server.json_str(qm, "tab", ""), "jobs")
                    assert_eq(
                      @recruiting_server.json_str(qm, "job_id", ""),
                      "job_demo_001",
                    )
                  }
                  _ => abort("missing query")
                }
              _ => abort("missing open")
            }
          }
          if id == "cnd_demo_001" {
            saw_cand = true
            match em.get("open") {
              Some(Object(om)) =>
                match om.get("query") {
                  Some(Object(qm)) => {
                    assert_eq(
                      @recruiting_server.json_str(qm, "tab", ""),
                      "candidates",
                    )
                    assert_eq(
                      @recruiting_server.json_str(qm, "candidate_id", ""),
                      "cnd_demo_001",
                    )
                  }
                  _ => abort("missing query")
                }
              _ => abort("missing open")
            }
          }
        }
        _ => abort("entry must be object")
      }
    }
    assert_true(saw_job)
    assert_true(saw_cand)

    // 4. Pagination with limit=2 & cursor stepping, plus fallback ?q= and Accept-Language: en-US
    let en_headers = bearer_headers("dta_admin_token")
    en_headers[@http.CaseInsensitiveString("Accept-Language")] = "en-US,en;q=0.9"
    let (r_p1, b_p1) = @http.get(
      "\{base_url}/api/unified-search?q=%E5%85%A8%E6%A0%88&limit=2&cursor=0",
      headers=en_headers,
    )
    assert_eq(r_p1.code, 200)
    let p1_obj = parse_obj(b_p1.text())
    let p1_entries = match p1_obj.get("entries") {
      Some(Array(arr)) => arr
      _ => abort("missing p1 entries")
    }
    assert_eq(p1_entries.length(), 2)
    assert_eq(@recruiting_server.json_bool(p1_obj, "isPaginated", false), true)
    let next_cursor = @recruiting_server.json_str(p1_obj, "cursor", "")
    assert_eq(next_cursor, "2")
    // Verify English tag localization
    match p1_entries[0] {
      Object(em) => {
        validate_unified_entry(em)
        match em.get("tags") {
          Some(Array(tags)) =>
            match tags[0] {
              Object(tm) => {
                let tname = @recruiting_server.json_str(tm, "name", "")
                assert_true(tname == "Job" || tname == "Candidate")
              }
              _ => abort("invalid tag")
            }
          _ => abort("missing tags")
        }
      }
      _ => abort("invalid entry")
    }

    let (r_p2, b_p2) = @http.get(
      "\{base_url}/api/unified-search?q=%E5%85%A8%E6%A0%88&limit=2&cursor=\{next_cursor}",
      headers=en_headers,
    )
    assert_eq(r_p2.code, 200)
    let p2_obj = parse_obj(b_p2.text())
    let p2_entries = match p2_obj.get("entries") {
      Some(Array(arr)) => arr
      _ => abort("missing p2 entries")
    }
    assert_eq(p2_entries.length(), 2)
    // No duplicate IDs across page 1 and page 2
    let p1_id0 = match p1_entries[0] {
      Object(m) => @recruiting_server.json_str(m, "id", "")
      _ => ""
    }
    let p1_id1 = match p1_entries[1] {
      Object(m) => @recruiting_server.json_str(m, "id", "")
      _ => ""
    }
    for item in p2_entries {
      match item {
        Object(m) => {
          let id = @recruiting_server.json_str(m, "id", "")
          assert_true(id != p1_id0 && id != p1_id1)
        }
        _ => ()
      }
    }

    // Past-end cursor returns empty entries & isPaginated=false & cursor=null
    let (r_end, b_end) = @http.get(
      "\{base_url}/api/unified-search?term=%E5%85%A8%E6%A0%88&limit=5&cursor=99",
      headers=bearer_headers("dta_admin_token"),
    )
    assert_eq(r_end.code, 200)
    let end_obj = parse_obj(b_end.text())
    match end_obj.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("missing entries")
    }
    assert_eq(@recruiting_server.json_bool(end_obj, "isPaginated", true), false)
    assert_true(end_obj.get("cursor") is Some(Null))

    // 5. Permission isolation: stranger CANNOT see seeded candidates, even by exact name / email / offer / notes
    let (r_stranger_cand, b_stranger_cand) = @http.get(
      "\{base_url}/api/unified-search?term=linchen.dev@example.com",
      headers=bearer_headers("dta_stranger_token"),
    )
    assert_eq(r_stranger_cand.code, 200)
    match parse_obj(b_stranger_cand.text()).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("missing entries")
    }

    // Stranger searching "Offer" (matches cnd_demo_005 for admin) gets 0 results
    let (r_admin_offer, b_admin_offer) = @http.get(
      "\{base_url}/api/unified-search?term=Offer",
      headers=bearer_headers("dta_admin_token"),
    )
    assert_eq(r_admin_offer.code, 200)
    let admin_offer_entries = match parse_obj(b_admin_offer.text()).get("entries") {
      Some(Array(arr)) => arr
      _ => abort("missing entries")
    }
    assert_true(admin_offer_entries.length() >= 1)

    let (r_stranger_offer, b_stranger_offer) = @http.get(
      "\{base_url}/api/unified-search?term=Offer",
      headers=bearer_headers("dta_stranger_token"),
    )
    assert_eq(r_stranger_offer.code, 200)
    match parse_obj(b_stranger_offer.text()).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("missing entries")
    }

    // Stranger searching "全栈" only sees the job, ZERO candidates
    let (r_stranger_job, b_stranger_job) = @http.get(
      "\{base_url}/api/unified-search?term=%E5%85%A8%E6%A0%88",
      headers=bearer_headers("dta_stranger_token"),
    )
    assert_eq(r_stranger_job.code, 200)
    let sj_entries = match parse_obj(b_stranger_job.text()).get("entries") {
      Some(Array(arr)) => arr
      _ => abort("missing entries")
    }
    assert_eq(sj_entries.length(), 1)
    match sj_entries[0] {
      Object(em) => assert_eq(@recruiting_server.json_str(em, "id", ""), "job_demo_001")
      _ => abort("invalid entry")
    }

    // 6. Owner creates a job with interviewer=20 and a private candidate: owner & interviewer see it, stranger cannot
    let (r_nj, b_nj) = @http.post(
      "\{base_url}/api/jobs",
      "{\"title\":\"安全架构师\",\"departmentName\":\"安全团队\",\"location\":\"北京\",\"interviewers\":[{\"userid\":20,\"nickname\":\"一线面试官\"}]}",
      headers=json_headers(token="dta_owner_token"),
    )
    assert_eq(r_nj.code, 201)
    let nj_id = match parse_obj(b_nj.text()).get("job") {
      Some(Object(m)) => @recruiting_server.json_str(m, "id", "")
      _ => abort("missing job")
    }
    let (r_nc, b_nc) = @http.post(
      "\{base_url}/api/candidates",
      "{\"jobId\":\"\{nj_id}\",\"name\":\"赵秘语\",\"email\":\"secret.zhao@example.com\",\"stage\":\"offer\",\"notes\":\"机密薪酬审批中\"}",
      headers=json_headers(token="dta_owner_token"),
    )
    assert_eq(r_nc.code, 201)
    let nc_id = match parse_obj(b_nc.text()).get("candidate") {
      Some(Object(m)) => @recruiting_server.json_str(m, "id", "")
      _ => abort("missing candidate")
    }

    // Assigned interviewer (userid=20) CAN find 赵秘语
    let (r_iv_hit, b_iv_hit) = @http.get(
      "\{base_url}/api/unified-search?term=secret.zhao@example.com",
      headers=bearer_headers("dta_interviewer_token"),
    )
    assert_eq(r_iv_hit.code, 200)
    let iv_entries = match parse_obj(b_iv_hit.text()).get("entries") {
      Some(Array(arr)) => arr
      _ => abort("missing entries")
    }
    assert_eq(iv_entries.length(), 1)
    match iv_entries[0] {
      Object(em) => assert_eq(@recruiting_server.json_str(em, "id", ""), nc_id)
      _ => abort("invalid entry")
    }

    // Stranger CANNOT find 赵秘语 even via private notes text
    let (r_sg_notes, b_sg_notes) = @http.get(
      "\{base_url}/api/unified-search?term=%E6%9C%BA%E5%AF%86%E8%96%AA%E9%85%AC",
      headers=bearer_headers("dta_stranger_token"),
    )
    assert_eq(r_sg_notes.code, 200)
    match parse_obj(b_sg_notes.text()).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("missing entries")
    }
  })
}
