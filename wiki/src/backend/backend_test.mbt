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
  let j = @json.parse(raw) catch { e => abort("Invalid JSON: \{e}\nraw=\{raw}") }
  match j {
    Object(m) => m
    _ => abort("Expected JSON object, got: \{raw}")
  }
}

///|
fn test_admin() -> @wiki_server.AuthUser {
  {
    userid: 1,
    nickname: "管理员张明",
    email: "admin@dootask.local",
    avatar: "",
    is_admin: true,
    token: "admin-token",
    dept_ids: [10],
  }
}

///|
fn test_member_eng() -> @wiki_server.AuthUser {
  {
    userid: 2,
    nickname: "研发李华",
    email: "lihua@dootask.local",
    avatar: "",
    is_admin: false,
    token: "eng-token",
    dept_ids: [10],
  }
}

///|
fn test_member_sales() -> @wiki_server.AuthUser {
  {
    userid: 3,
    nickname: "销售王芳",
    email: "wangfang@dootask.local",
    avatar: "",
    is_admin: false,
    token: "sales-token",
    dept_ids: [20],
  }
}

///|
fn install_test_hooks(app : @wiki_server.AppState) -> Unit {
  app.set_auth_hook(
    Some(tok => {
      if tok == "admin-token" {
        Some(test_admin())
      } else if tok == "eng-token" {
        Some(test_member_eng())
      } else if tok == "sales-token" {
        Some(test_member_sales())
      } else {
        None
      }
    }),
  )
  app.set_departments_hook(
    Some(() => [
      { id: 10, name: "研发中心", parent_id: 0, level: 0, member_count: 5 },
      { id: 20, name: "市场与销售部", parent_id: 0, level: 0, member_count: 4 },
    ]),
  )
}

///|
async fn with_test_server(
  skip_seed~ : Bool = false,
  run : async (@wiki_server.AppState, String, String) -> Unit,
) -> Unit {
  let tmp = @fs.tmpdir(prefix="wiki_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })

  let sdir = "\{tmp}/public"
  let udir = "\{tmp}/uploads"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir("\{sdir}/assets", permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(udir, permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file(
    "\{sdir}/index.html",
    "<!doctype html><html><body>Wiki SPA</body></html>",
  )
  @fs.write_file("\{sdir}/assets/app.js", "console.log('wiki-plain');")
  @fs.write_file("\{sdir}/assets/app.js.br", "FAKE_BROTLI_BYTES")
  @fs.write_file("\{sdir}/assets/app.js.gz", "FAKE_GZIP_BYTES")

  let config : @wiki_server.AppConfig = {
    db_path: "\{tmp}/wiki.db",
    uploads_dir: udir,
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "wiki",
    app_secret: "",
    admin_user_ids: [1],
    skip_seed,
    dev_bypass_auth: false,
  }
  let app = @wiki_server.AppState::init(config)
  defer app.close()
  install_test_hooks(app)

  let addr = @socket.Addr::parse("127.0.0.1:0")
  let srv = @http.Server(addr, reuse_addr=true)
  defer srv.close()
  let base_url = "http://127.0.0.1:\{srv.addr.port()}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))
    run(app, base_url, sdir)
  })
}

///|
async test "health, WAL, FTS5 probe, idempotent seed & 401 auth" {
  with_test_server((app, base_url, _sdir) => {
    // 1. WAL mode check
    assert_eq(app.store.journal_mode().to_lower(), "wal")

    // 2. Health endpoint & FTS5 capability reporting
    let (res, body) = @http.get("\{base_url}/api/health")
    assert_eq(res.code, 200)
    let health = parse_obj(body.text())
    assert_eq(health.get("status"), Some(Json::string("ok")))
    assert_eq(health.get("engine"), Some(Json::string("moonbit-native")))
    let fts5_enabled = match health.get("fts5Enabled") {
      Some(True) => true
      Some(False) => false
      _ => abort("missing fts5Enabled")
    }
    assert_eq(fts5_enabled, app.store.is_fts5_enabled())
    println(
      "[FTS5 Probe] fts5Enabled=\{fts5_enabled}, searchEngine=\{app.store.search_engine()}",
    )

    // 3. Unauthenticated internal endpoints must return 401
    let (r401, _) = @http.get("\{base_url}/api/me")
    assert_eq(r401.code, 401)
    let (r401_spaces, _) = @http.get("\{base_url}/api/spaces")
    assert_eq(r401_spaces.code, 401)
    let (r401_search, _) = @http.get("\{base_url}/api/search?q=SOP")
    assert_eq(r401_search.code, 401)

    // 4. Verify idempotent seed: 2 spaces, help has 4 published + 1 draft, eng-sop has 3 docs
    let (r_spaces, b_spaces) = @http.get(
      "\{base_url}/api/spaces",
      headers=bearer_headers("admin-token"),
    )
    assert_eq(r_spaces.code, 200)
    let sp_obj = parse_obj(b_spaces.text())
    match sp_obj.get("spaces") {
      Some(Array(arr)) => assert_eq(arr.length(), 2)
      _ => abort("expected 2 seeded spaces")
    }
    // Re-running seed_if_empty must be idempotent
    app.store.seed_if_empty()
    assert_eq(app.store.count_spaces(), 2)
  })
}

///|
async test "public help center privacy isolation and draft exclusion" {
  with_test_server((_app, base_url, _sdir) => {
    // 1. Private space `eng-sop` MUST NOT be accessible publicly
    let (r_priv, _) = @http.get("\{base_url}/api/public/spaces/eng-sop")
    assert_eq(r_priv.code, 404)

    // 2. Public space `help` returns ONLY the 4 published docs (excludes 1 draft)
    let (r_pub, b_pub) = @http.get("\{base_url}/api/public/spaces/help")
    assert_eq(r_pub.code, 200)
    let raw_pub = b_pub.text()
    // Ensure internal/private fields never leak
    assert_false(raw_pub.contains("createdBy"))
    assert_false(raw_pub.contains("allowedUserIds"))
    assert_false(raw_pub.contains("v2-roadmap-draft"))
    let obj_pub = parse_obj(raw_pub)
    match obj_pub.get("docs") {
      Some(Array(arr)) => assert_eq(arr.length(), 4)
      _ => abort("expected 4 published public docs")
    }

    // 3. Direct access to draft doc in public space MUST return 404
    let (r_draft, _) = @http.get(
      "\{base_url}/api/public/spaces/help/docs/v2-roadmap-draft",
    )
    assert_eq(r_draft.code, 404)

    // 4. Published doc returns sanitized payload without ownerUserId / comments / acks
    let (r_doc, b_doc) = @http.get(
      "\{base_url}/api/public/spaces/help/docs/quick-start",
    )
    assert_eq(r_doc.code, 200)
    let raw_doc = b_doc.text()
    assert_false(raw_doc.contains("ownerUserId"))
    assert_false(raw_doc.contains("comments"))
    assert_false(raw_doc.contains("acks"))
    assert_true(raw_doc.contains("快速入门指南"))

    // 5. Public search MUST NOT return draft content ("商业化定价") or private space content ("封网")
    let (r_s1, b_s1) = @http.get(
      "\{base_url}/api/public/spaces/help/search?q=%E5%95%86%E4%B8%9A%E5%8C%96",
    )
    assert_eq(r_s1.code, 200)
    match parse_obj(b_s1.text()).get("results") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("expected empty results for draft keyword")
    }

    // 6. Public search finds published doc ("iframe")
    let (r_s2, b_s2) = @http.get(
      "\{base_url}/api/public/spaces/help/search?q=iframe",
    )
    assert_eq(r_s2.code, 200)
    match parse_obj(b_s2.text()).get("results") {
      Some(Array(arr)) => assert_true(arr.length() >= 1)
      _ => abort("expected hit for iframe")
    }
  })
}

///|
async test "multi-space permission isolation (restricted by dept & user, all_read)" {
  with_test_server((_app, base_url, _sdir) => {
    // Admin creates a restricted space only for dept 10 (研发中心)
    let payload = Json::object(
      Map([
        ("name", Json::string("核心架构机密库")),
        ("slug", Json::string("arch-secret")),
        ("accessScope", Json::string("restricted")),
        ("allowedDeptIds", Json::array([Json::number(10.0)])),
        ("isPublic", Json::boolean(false)),
      ]),
    ).stringify()
    let (r_sp, b_sp) = @http.post(
      "\{base_url}/api/spaces",
      payload,
      headers=json_headers(token="admin-token"),
    )
    assert_eq(r_sp.code, 201)
    let sp_id = match parse_obj(b_sp.text()).get("space") {
      Some(Object(m)) =>
        match m.get("id") {
          Some(String(id)) => id
          _ => abort("no space id")
        }
      _ => abort("no space object")
    }

    // Eng member (dept 10) CAN create a doc inside restricted space
    let doc_payload = Json::object(
      Map([
        ("title", Json::string("KMS 密钥轮换机密手册")),
        ("contentMd", Json::string("包含核心密钥轮换指令与专属标识 SecretTokenXYZ999。")),
        ("status", Json::string("published")),
      ]),
    ).stringify()
    let (r_doc, _) = @http.post(
      "\{base_url}/api/spaces/\{sp_id}/docs",
      doc_payload,
      headers=json_headers(token="eng-token"),
    )
    assert_eq(r_doc.code, 201)

    // Sales member (dept 20) MUST get 403 when reading the restricted space
    let (r_forbid, _) = @http.get(
      "\{base_url}/api/spaces/\{sp_id}/docs",
      headers=bearer_headers("sales-token"),
    )
    assert_eq(r_forbid.code, 403)

    // Sales member searching for SecretTokenXYZ999 MUST get 0 results!
    let (r_s_sales, b_s_sales) = @http.get(
      "\{base_url}/api/search?q=SecretTokenXYZ999",
      headers=bearer_headers("sales-token"),
    )
    assert_eq(r_s_sales.code, 200)
    match parse_obj(b_s_sales.text()).get("results") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("sales must not see restricted search hits")
    }

    // Eng member searching for SecretTokenXYZ999 MUST find 1 hit!
    let (r_s_eng, b_s_eng) = @http.get(
      "\{base_url}/api/search?q=SecretTokenXYZ999",
      headers=bearer_headers("eng-token"),
    )
    assert_eq(r_s_eng.code, 200)
    match parse_obj(b_s_eng.text()).get("results") {
      Some(Array(arr)) => assert_eq(arr.length(), 1)
      _ => abort("eng must see restricted search hit")
    }

    // Federated unified-search endpoint (contract 1.5):
    // 1) Unauthenticated -> 401
    let (r_u401, _) = @http.get("\{base_url}/api/unified-search?term=SOP")
    assert_eq(r_u401.code, 401)
    // 2) Sales member MUST NOT see restricted eng doc
    let (r_u_sales, b_u_sales) = @http.get(
      "\{base_url}/api/unified-search?term=SecretTokenXYZ999",
      headers=bearer_headers("sales-token"),
    )
    assert_eq(r_u_sales.code, 200)
    match parse_obj(b_u_sales.text()).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("unified-search sales must not see restricted hits")
    }
    // 3) Eng member sees restricted hit with open.query(space_id, doc_id)
    let (r_u_eng, b_u_eng) = @http.get(
      "\{base_url}/api/unified-search?term=SecretTokenXYZ999",
      headers=bearer_headers("eng-token"),
    )
    assert_eq(r_u_eng.code, 200)
    match parse_obj(b_u_eng.text()).get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 1)
        match arr[0] {
          Object(entry) =>
            match entry.get("open") {
              Some(Object(open_obj)) => {
                assert_eq(open_obj.get("key"), Some(Json::string("home")))
                match open_obj.get("query") {
                  Some(Object(q)) => {
                    assert_eq(q.get("space_id"), Some(Json::string(sp_id)))
                    assert_true(q.get("doc_id") is Some(Json::String(_)))
                  }
                  _ => abort("missing open.query")
                }
              }
              _ => abort("missing open")
            }
          _ => abort("entry not object")
        }
      }
      _ => abort("unified-search eng must see restricted hit")
    }
    // 4) Cursor pagination (limit=1) & ::: callout fence stripped from desc snippet
    let (r_u_p1, b_u_p1) = @http.get(
      "\{base_url}/api/unified-search?term=SOP&limit=1",
      headers=bearer_headers("admin-token"),
    )
    assert_eq(r_u_p1.code, 200)
    let p1 = parse_obj(b_u_p1.text())
    assert_eq(p1.get("isPaginated"), Some(Json::boolean(true)))
    assert_eq(p1.get("cursor"), Some(Json::string("1")))
    match p1.get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 1)
        match arr[0] {
          Object(entry) =>
            match entry.get("desc") {
              Some(String(desc)) => assert_true(!desc.contains(":::"))
              _ => abort("missing desc")
            }
          _ => abort("entry not object")
        }
      }
      _ => abort("p1 entries missing")
    }
    let (r_u_p2, b_u_p2) = @http.get(
      "\{base_url}/api/unified-search?term=SOP&limit=1&cursor=1",
      headers=bearer_headers("admin-token"),
    )
    assert_eq(r_u_p2.code, 200)
    match parse_obj(b_u_p2.text()).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 1)
      _ => abort("p2 entries missing")
    }

    // Admin creates an all_read space: sales can read but gets 403 on write
    let ro_payload = Json::object(
      Map([
        ("name", Json::string("公司规章制度")),
        ("slug", Json::string("company-policy")),
        ("accessScope", Json::string("all_read")),
      ]),
    ).stringify()
    let (r_ro, b_ro) = @http.post(
      "\{base_url}/api/spaces",
      ro_payload,
      headers=json_headers(token="admin-token"),
    )
    assert_eq(r_ro.code, 201)
    let ro_id = match parse_obj(b_ro.text()).get("space") {
      Some(Object(m)) =>
        match m.get("id") {
          Some(String(id)) => id
          _ => abort("no ro id")
        }
      _ => abort("no ro space")
    }
    let (r_ro_get, _) = @http.get(
      "\{base_url}/api/spaces/\{ro_id}/docs",
      headers=bearer_headers("sales-token"),
    )
    assert_eq(r_ro_get.code, 200)
    let (r_ro_post, _) = @http.post(
      "\{base_url}/api/spaces/\{ro_id}/docs",
      doc_payload,
      headers=json_headers(token="sales-token"),
    )
    assert_eq(r_ro_post.code, 403)
  })
}

///|
async test "version snapshots, rollback, tree cycle guard & review freshness" {
  with_test_server((_app, base_url, _sdir) => {
    // 1. Seeded doc `doc_sop_release` has 3 versions
    let (r_vers, b_vers) = @http.get(
      "\{base_url}/api/docs/doc_sop_release/versions",
      headers=bearer_headers("admin-token"),
    )
    assert_eq(r_vers.code, 200)
    let v1_id = match parse_obj(b_vers.text()).get("versions") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 3)
        // Last element is v1 (DESC order)
        match arr[2] {
          Object(m) =>
            match m.get("id") {
              Some(String(id)) => id
              _ => abort("no v1 id")
            }
          _ => abort("bad v1")
        }
      }
      _ => abort("expected 3 versions")
    }

    // 2. Rollback to v1 creates v4 with v1's content
    let (r_rb, b_rb) = @http.post(
      "\{base_url}/api/docs/doc_sop_release/versions/\{v1_id}/rollback",
      "{}",
      headers=json_headers(token="admin-token"),
    )
    assert_eq(r_rb.code, 200)
    let rb_doc = match parse_obj(b_rb.text()).get("doc") {
      Some(Object(m)) => m
      _ => abort("no rolled-back doc")
    }
    assert_eq(rb_doc.get("versionNum"), Some(Json::number(4.0)))
    match rb_doc.get("contentMd") {
      Some(String(md)) => assert_true(md.contains("合并至 main 分支"))
      _ => abort("expected v1 content restored")
    }

    // 3. Stale doc `doc_sop_postmortem` becomes fresh after review-confirm
    let (r_stale_pre, b_stale_pre) = @http.get(
      "\{base_url}/api/docs/doc_sop_postmortem",
      headers=bearer_headers("admin-token"),
    )
    assert_eq(r_stale_pre.code, 200)
    match parse_obj(b_stale_pre.text()).get("doc") {
      Some(Object(m)) => assert_eq(m.get("isStale"), Some(Json::boolean(true)))
      _ => abort("expected stale doc")
    }
    let (r_rev, b_rev) = @http.post(
      "\{base_url}/api/docs/doc_sop_postmortem/review-confirm",
      "{}",
      headers=json_headers(token="admin-token"),
    )
    assert_eq(r_rev.code, 200)
    match parse_obj(b_rev.text()).get("doc") {
      Some(Object(m)) => assert_eq(m.get("isStale"), Some(Json::boolean(false)))
      _ => abort("expected fresh doc after review-confirm")
    }

    // 4. Tree cycle guard: cannot move parent `doc_help_quickstart` under its child `doc_help_spaces`
    let cycle_body = Json::object(
      Map([("parentId", Json::string("doc_help_spaces"))]),
    ).stringify()
    let (r_cyc, _) = @http.post(
      "\{base_url}/api/docs/doc_help_quickstart/move",
      cycle_body,
      headers=json_headers(token="admin-token"),
    )
    assert_eq(r_cyc.code, 400)
  })
}

///|
async test "XSS sanitization & strict image upload whitelist" {
  // Unit check on Markdown sanitizer
  let dirty = "<script>alert(1)</script> [click](javascript:alert(2)) <svg onload=alert(3)>"
  let clean = @wiki_server.sanitize_markdown(dirty)
  assert_false(clean.contains("<script"))
  assert_false(clean.contains("javascript:"))
  assert_false(clean.contains("<svg"))

  with_test_server((_app, base_url, _sdir) => {
    // 1. Valid minimal PNG accepted
    let png_bytes = Bytes::from_array([
      b'\x89', b'\x50', b'\x4E', b'\x47', b'\x0D', b'\x0A', b'\x1A', b'\x0A',
      b'\x00', b'\x00', b'\x00', b'\x0D', b'\x49', b'\x48', b'\x44', b'\x52',
    ])
    let png_payload = Json::object(
      Map([
        ("filename", Json::string("screenshot.png")),
        ("contentType", Json::string("image/png")),
        ("contentBase64", Json::string(@plugin_kit.base64_encode(png_bytes))),
        ("spaceId", Json::string("spc_demo_help")),
      ]),
    ).stringify()
    let (r_ok, b_ok) = @http.post(
      "\{base_url}/api/uploads/image",
      png_payload,
      headers=json_headers(token="admin-token"),
    )
    assert_eq(r_ok.code, 201)
    let att_id = match parse_obj(b_ok.text()).get("id") {
      Some(String(id)) => id
      _ => abort("missing attachment id")
    }
    let (r_get_pub, b_get_pub) = @http.get(
      "\{base_url}/api/public/assets/\{att_id}",
    )
    assert_eq(r_get_pub.code, 200)
    assert_eq(b_get_pub.binary(), png_bytes)

    // 2. SVG upload MUST be rejected (HTTP 400)
    let svg_b64 = @plugin_kit.base64_encode(
      @utf8.encode("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"),
    )
    let svg_payload = Json::object(
      Map([
        ("filename", Json::string("evil.svg")),
        ("contentType", Json::string("image/svg+xml")),
        ("contentBase64", Json::string(svg_b64)),
      ]),
    ).stringify()
    let (r_svg, _) = @http.post(
      "\{base_url}/api/uploads/image",
      svg_payload,
      headers=json_headers(token="admin-token"),
    )
    assert_eq(r_svg.code, 400)

    // 3. Disguised HTML/script renamed to .png MUST be rejected (HTTP 400)
    let fake_png_b64 = @plugin_kit.base64_encode(
      @utf8.encode("<html><body><script>alert(1)</script></body></html>"),
    )
    let fake_payload = Json::object(
      Map([
        ("filename", Json::string("disguised.png")),
        ("contentType", Json::string("image/png")),
        ("contentBase64", Json::string(fake_png_b64)),
      ]),
    ).stringify()
    let (r_fake, _) = @http.post(
      "\{base_url}/api/uploads/image",
      fake_payload,
      headers=json_headers(token="admin-token"),
    )
    assert_eq(r_fake.code, 400)
  })
}

///|
async test "acks, comments, visitor feedback loop, 60s export short link & .br/.gz static" {
  with_test_server((_app, base_url, _sdir) => {
    // 1. Read ack & comment
    let (r_ack, b_ack) = @http.post(
      "\{base_url}/api/docs/doc_sop_release/ack",
      "{}",
      headers=json_headers(token="eng-token"),
    )
    assert_eq(r_ack.code, 200)
    assert_true(b_ack.text().contains("研发李华"))

    let (r_cmt, b_cmt) = @http.post(
      "\{base_url}/api/docs/doc_sop_release/comments",
      Json::object(Map([("content", Json::string("文档很实用！"))])).stringify(),
      headers=json_headers(token="eng-token"),
    )
    assert_eq(r_cmt.code, 201)
    assert_true(b_cmt.text().contains("文档很实用"))

    // 2. Public visitor feedback flows into internal health view
    let (r_fb, b_fb) = @http.post(
      "\{base_url}/api/public/spaces/help/docs/quick-start/feedback",
      Json::object(
        Map([
          ("helpful", Json::boolean(false)),
          ("reason", Json::string("缺少视频演示")),
        ]),
      ).stringify(),
      headers=json_headers(),
    )
    assert_eq(r_fb.code, 201)
    let fb_id = match parse_obj(b_fb.text()).get("id") {
      Some(String(id)) => id
      _ => abort("missing fb id")
    }
    let (r_health, b_health) = @http.get(
      "\{base_url}/api/spaces/spc_demo_help/health",
      headers=bearer_headers("admin-token"),
    )
    assert_eq(r_health.code, 200)
    assert_true(b_health.text().contains("缺少视频演示"))

    // Resolve feedback
    let (r_res, _) = @http.request(
      "\{base_url}/api/feedback/\{fb_id}",
      @http.Patch,
      json_headers(token="admin-token"),
      Json::object(Map([("resolved", Json::boolean(true))])).stringify(),
    )
    assert_eq(r_res.code, 200)

    // 3. 60s one-time download short link: first GET 200, second GET 404
    let exp_b64 = @plugin_kit.base64_encode(@utf8.encode("# Exported Wiki Doc"))
    let (r_exp, b_exp) = @http.post(
      "\{base_url}/api/exports",
      Json::object(
        Map([
          ("filename", Json::string("guide.md")),
          ("contentBase64", Json::string(exp_b64)),
        ]),
      ).stringify(),
      headers=json_headers(token="admin-token"),
    )
    assert_eq(r_exp.code, 200)
    let dl_url = match parse_obj(b_exp.text()).get("downloadUrl") {
      Some(String(u)) => u
      _ => abort("missing downloadUrl")
    }
    let (r_dl1, b_dl1) = @http.get("\{base_url}\{dl_url}")
    assert_eq(r_dl1.code, 200)
    assert_eq(b_dl1.text(), "# Exported Wiki Doc")
    let (r_dl2, _) = @http.get("\{base_url}\{dl_url}")
    assert_eq(r_dl2.code, 404)

    // 4. Pre-compressed .br / .gz static serving with Vary: Accept-Encoding
    let br_h : Map[@http.CaseInsensitiveString, String] = Map([
      (@http.CaseInsensitiveString("Accept-Encoding"), "gzip, deflate, br"),
    ])
    let (r_br, b_br) = @http.get("\{base_url}/apps/wiki/assets/app.js", headers=br_h)
    assert_eq(r_br.code, 200)
    assert_eq(
      r_br.headers.get(@http.CaseInsensitiveString("content-encoding")),
      Some("br"),
    )
    assert_eq(
      r_br.headers.get(@http.CaseInsensitiveString("vary")),
      Some("Accept-Encoding"),
    )
    assert_eq(b_br.text(), "FAKE_BROTLI_BYTES")

    let gz_h : Map[@http.CaseInsensitiveString, String] = Map([
      (@http.CaseInsensitiveString("Accept-Encoding"), "gzip"),
    ])
    let (r_gz, b_gz) = @http.get("\{base_url}/apps/wiki/assets/app.js", headers=gz_h)
    assert_eq(r_gz.code, 200)
    assert_eq(
      r_gz.headers.get(@http.CaseInsensitiveString("content-encoding")),
      Some("gzip"),
    )
    assert_eq(b_gz.text(), "FAKE_GZIP_BYTES")

    // Missing /assets/* returns 404, SPA route falls back to index.html
    let (r_miss, _) = @http.get("\{base_url}/apps/wiki/assets/missing.js")
    assert_eq(r_miss.code, 404)
    let (r_spa, b_spa) = @http.get("\{base_url}/apps/wiki/p/help")
    assert_eq(r_spa.code, 200)
    assert_true(b_spa.text().contains("Wiki SPA"))
  })
}
