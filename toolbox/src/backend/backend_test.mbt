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
fn admin_user() -> @toolbox_server.AuthUser {
  {
    userid: 101,
    nickname: "陈管理员",
    email: "admin@example.com",
    avatar: "/uploads/admin.png",
    is_admin: true,
    token: "dta_admin_token",
  }
}

///|
fn member_user() -> @toolbox_server.AuthUser {
  {
    userid: 202,
    nickname: "林研发",
    email: "dev@example.com",
    avatar: "/uploads/dev.png",
    is_admin: false,
    token: "dta_member_token",
  }
}

///|
fn other_user() -> @toolbox_server.AuthUser {
  {
    userid: 303,
    nickname: "周设计",
    email: "design@example.com",
    avatar: "/uploads/design.png",
    is_admin: false,
    token: "dta_other_token",
  }
}

///|
async fn with_test_server(
  skip_seed~ : Bool = false,
  run : async (@toolbox_server.AppState, String) -> Unit,
) -> Unit {
  let tmp = @fs.tmpdir(prefix="toolbox_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })

  let sdir = "\{tmp}/public"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir("\{sdir}/assets", permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file(
    "\{sdir}/index.html",
    "<!doctype html><html><body>Toolbox SPA</body></html>",
  )
  @fs.write_file("\{sdir}/assets/main.js", "console.log('toolbox');")
  @fs.write_file("\{sdir}/assets/main.js.br", "PRECOMPRESSED_BROTLI")
  @fs.write_file("\{sdir}/assets/main.js.gz", "PRECOMPRESSED_GZIP")

  let config : @toolbox_server.AppConfig = {
    db_path: "\{tmp}/toolbox.db",
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "toolbox",
    app_secret: "",
    version: "0.1.0",
    admin_user_ids: [101],
    skip_seed,
    dev_bypass_auth: false,
  }
  let app = @toolbox_server.AppState::init(config)
  defer app.close()

  app.set_auth_hook(
    Some(tok => if tok == "dta_admin_token" {
      Some(admin_user())
    } else if tok == "dta_member_token" {
      Some(member_user())
    } else if tok == "dta_other_token" {
      Some(other_user())
    } else {
      None
    }),
  )

  let addr = @socket.Addr::parse("127.0.0.1:0")
  let srv = @http.Server(addr, reuse_addr=true)
  let base_url = "http://\{srv.addr}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))
    run(app, base_url)
    srv.close()
  })
}

///|
test "expires_in_to_ms validates allowed TTL options" {
  assert_eq(@toolbox_server.expires_in_to_ms("1h"), Some(3_600_000L))
  assert_eq(@toolbox_server.expires_in_to_ms("24h"), Some(86_400_000L))
  assert_eq(@toolbox_server.expires_in_to_ms("7d"), Some(604_800_000L))
  assert_eq(@toolbox_server.expires_in_to_ms("30d"), Some(2_592_000_000L))
  assert_eq(@toolbox_server.expires_in_to_ms("999d"), None)
}

///|
async test "health, auth 401 enforcement, and static SPA negotiation" {
  with_test_server(skip_seed=false, (_app, base) => {
    // Health check requires no auth
    let (res_h, body_h) = @http.get("\{base}/api/health")
    assert_eq(res_h.code, 200)
    let obj_h = parse_obj(body_h.text())
    assert_eq(obj_h.get("ok"), Some(Json::boolean(true)))
    assert_eq(obj_h.get("service"), Some(Json::string("toolbox")))

    // /api/me without Bearer token -> 401
    let (res_unauth, _) = @http.get("\{base}/api/me")
    assert_eq(res_unauth.code, 401)

    // /api/me with invalid token -> 401
    let (res_bad, _) = @http.get(
      "\{base}/api/me",
      headers=bearer_headers("dta_invalid"),
    )
    assert_eq(res_bad.code, 401)

    // Precompressed Brotli & Gzip static asset negotiation
    let br_h : Map[@http.CaseInsensitiveString, String] = Map([])
    br_h[@http.CaseInsensitiveString("Accept-Encoding")] = "gzip, deflate, br"
    let (res_br, body_br) = @http.get("\{base}/assets/main.js", headers=br_h)
    assert_eq(res_br.code, 200)
    assert_eq(body_br.text(), "PRECOMPRESSED_BROTLI")

    let gz_h : Map[@http.CaseInsensitiveString, String] = Map([])
    gz_h[@http.CaseInsensitiveString("Accept-Encoding")] = "gzip"
    let (res_gz, body_gz) = @http.get("\{base}/assets/main.js", headers=gz_h)
    assert_eq(res_gz.code, 200)
    assert_eq(body_gz.text(), "PRECOMPRESSED_GZIP")

    // SPA history fallback for public snippet route /s/abc123
    let (res_spa, body_spa) = @http.get("\{base}/s/abc123")
    assert_eq(res_spa.code, 200)
    assert_true(body_spa.text().contains("Toolbox SPA"))

    // Missing /assets/* returns 404 (not index.html)
    let (res_miss, _) = @http.get("\{base}/assets/does-not-exist.js")
    assert_eq(res_miss.code, 404)
  })
}

///|
async test "preferences favorites, pinned ordering, and recent deduplication" {
  with_test_server(skip_seed=true, (_app, base) => {
    let (res_me, body_me) = @http.get(
      "\{base}/api/me",
      headers=bearer_headers("dta_member_token"),
    )
    assert_eq(res_me.code, 200)
    let obj_me = parse_obj(body_me.text())
    assert_true(obj_me.contains("user"))
    assert_true(obj_me.contains("preferences"))

    // Save favorites & pinned
    let (res_put, body_put) = @http.put(
      "\{base}/api/preferences",
      "{\"favorites\":[\"json-formatter\",\"regex-tester\"],\"pinned\":[\"regex-tester\"]}",
      headers=json_headers(token="dta_member_token"),
    )
    assert_eq(res_put.code, 200)
    assert_true(body_put.text().contains("regex-tester"))

    // Record recent tools and verify order & dedupe
    let (r1, _) = @http.post(
      "\{base}/api/preferences/recent",
      "{\"toolId\":\"json-formatter\"}",
      headers=json_headers(token="dta_member_token"),
    )
    assert_eq(r1.code, 200)
    let (r2, _) = @http.post(
      "\{base}/api/preferences/recent",
      "{\"toolId\":\"cron-parser\"}",
      headers=json_headers(token="dta_member_token"),
    )
    assert_eq(r2.code, 200)
    let (r3, body3) = @http.post(
      "\{base}/api/preferences/recent",
      "{\"toolId\":\"json-formatter\"}",
      headers=json_headers(token="dta_member_token"),
    )
    assert_eq(r3.code, 200)
    let parsed = parse_obj(body3.text())
    match parsed.get("preferences") {
      Some(Object(p)) =>
        assert_eq(
          p.get("recent"),
          Some(
            Json::array([
              Json::string("json-formatter"),
              Json::string("cron-parser"),
            ]),
          ),
        )
      _ => abort("Missing preferences object")
    }
  })
}

///|
async test "presets seeding, private vs team isolation, and CRUD permissions" {
  with_test_server(skip_seed=false, (_app, base) => {
    // Built-in seeded presets are visible to all members
    let (res_seed, body_seed) = @http.get(
      "\{base}/api/presets",
      headers=bearer_headers("dta_member_token"),
    )
    assert_eq(res_seed.code, 200)
    assert_true(body_seed.text().contains("seed-regex-email-phone"))

    // Member creates a private preset
    let (res_priv, body_priv) = @http.post(
      "\{base}/api/presets",
      "{\"toolId\":\"regex-tester\",\"name\":\"My Secret Regex\",\"visibility\":\"private\",\"payload\":{\"pattern\":\"foo\"}}",
      headers=json_headers(token="dta_member_token"),
    )
    assert_eq(res_priv.code, 201)
    let priv_id = match parse_obj(body_priv.text()).get("preset") {
      Some(Object(m)) => @toolbox_server.json_str(m, "id", "")
      _ => abort("missing preset")
    }
    assert_true(priv_id.has_prefix("prs_"))

    // Other user cannot see member's private preset
    let (res_other, body_other) = @http.get(
      "\{base}/api/presets?toolId=regex-tester",
      headers=bearer_headers("dta_other_token"),
    )
    assert_eq(res_other.code, 200)
    assert_false(body_other.text().contains(priv_id))

    // Other user cannot delete member's preset -> 403
    let (res_forbid, _) = @http.request(
      "\{base}/api/presets/\{priv_id}",
      @http.Delete,
      bearer_headers("dta_other_token"),
      "",
    )
    assert_eq(res_forbid.code, 403)

    // Member updates private preset to team visibility
    let (res_upd, _) = @http.put(
      "\{base}/api/presets/\{priv_id}",
      "{\"visibility\":\"team\",\"name\":\"Shared Regex\"}",
      headers=json_headers(token="dta_member_token"),
    )
    assert_eq(res_upd.code, 200)

    // Now other user can see it
    let (res_other2, body_other2) = @http.get(
      "\{base}/api/presets?toolId=regex-tester",
      headers=bearer_headers("dta_other_token"),
    )
    assert_eq(res_other2.code, 200)
    assert_true(body_other2.text().contains("Shared Regex"))

    // Admin can delete any preset
    let (res_del, _) = @http.request(
      "\{base}/api/presets/\{priv_id}",
      @http.Delete,
      bearer_headers("dta_admin_token"),
      "",
    )
    assert_eq(res_del.code, 200)
  })
}

///|
async test "snippets expiration, burn-after-read reveal once, and public privacy" {
  with_test_server(skip_seed=true, (app, base) => {
    // 1. Create a public normal snippet
    let (res_pub, body_pub) = @http.post(
      "\{base}/api/snippets",
      "{\"title\":\"Nginx Config\",\"content\":\"server { listen 80; }\",\"language\":\"nginx\",\"visibility\":\"public\",\"expiresIn\":\"24h\",\"burnAfterRead\":false}",
      headers=json_headers(token="dta_member_token"),
    )
    assert_eq(res_pub.code, 201)
    let pub_obj = match parse_obj(body_pub.text()).get("snippet") {
      Some(Object(m)) => m
      _ => abort("missing snippet")
    }
    let pub_id = @toolbox_server.json_str(pub_obj, "id", "")
    let pub_tok = @toolbox_server.json_str(pub_obj, "shareToken", "")

    // Public viewer fetches without auth -> gets content, no creator private fields
    let (res_get_pub, body_get_pub) = @http.get(
      "\{base}/api/public/snippets/\{pub_tok}",
    )
    assert_eq(res_get_pub.code, 200)
    assert_true(body_get_pub.text().contains("server { listen 80; }"))
    assert_false(body_get_pub.text().contains("createdByName"))

    // Force-expire the snippet -> blocked & cleaned up -> 404
    app.store.set_snippet_expires_at_for_test(pub_id, 1000L)
    let (res_exp, _) = @http.get("\{base}/api/public/snippets/\{pub_tok}")
    assert_eq(res_exp.code, 404)

    // 2. Create a team-only snippet -> public endpoint must reject 404
    let (res_team, body_team) = @http.post(
      "\{base}/api/snippets",
      "{\"title\":\"Internal Runbook\",\"content\":\"kubectl get pods\",\"language\":\"bash\",\"visibility\":\"team\",\"expiresIn\":\"7d\",\"burnAfterRead\":false}",
      headers=json_headers(token="dta_member_token"),
    )
    assert_eq(res_team.code, 201)
    let team_obj = match parse_obj(body_team.text()).get("snippet") {
      Some(Object(m)) => m
      _ => abort("missing team snippet")
    }
    let team_tok = @toolbox_server.json_str(team_obj, "shareToken", "")
    let (res_team_pub, _) = @http.get("\{base}/api/public/snippets/\{team_tok}")
    assert_eq(res_team_pub.code, 404)

    // 3. Create a public burn-after-read snippet
    let (res_burn, body_burn) = @http.post(
      "\{base}/api/snippets",
      "{\"title\":\"One-time Key\",\"content\":\"TOP_SECRET_KEY_999\",\"language\":\"plaintext\",\"visibility\":\"public\",\"expiresIn\":\"1h\",\"burnAfterRead\":true}",
      headers=json_headers(token="dta_member_token"),
    )
    assert_eq(res_burn.code, 201)
    let burn_obj = match parse_obj(body_burn.text()).get("snippet") {
      Some(Object(m)) => m
      _ => abort("missing burn snippet")
    }
    let burn_tok = @toolbox_server.json_str(burn_obj, "shareToken", "")

    // GET metadata must NOT reveal or burn the secret (safe against link previews)
    let (res_meta, body_meta) = @http.get(
      "\{base}/api/public/snippets/\{burn_tok}",
    )
    assert_eq(res_meta.code, 200)
    assert_false(body_meta.text().contains("TOP_SECRET_KEY_999"))
    assert_true(body_meta.text().contains("\"requiresReveal\":true"))

    // First POST /reveal returns the secret and burns it
    let (res_rev1, body_rev1) = @http.post(
      "\{base}/api/public/snippets/\{burn_tok}/reveal",
      "",
    )
    assert_eq(res_rev1.code, 200)
    assert_true(body_rev1.text().contains("TOP_SECRET_KEY_999"))
    assert_true(body_rev1.text().contains("\"burned\":true"))

    // Second POST /reveal -> 404 (already burned!)
    let (res_rev2, _) = @http.post(
      "\{base}/api/public/snippets/\{burn_tok}/reveal",
      "",
    )
    assert_eq(res_rev2.code, 404)
  })
}

///|
async test "team popular tool usage stats increment, ranking, limit, and auth" {
  with_test_server(skip_seed=true, (_app, base) => {
    // Unauthenticated requests must be rejected with 401
    let (res_unauth_pop, _) = @http.get("\{base}/api/stats/popular")
    assert_eq(res_unauth_pop.code, 401)
    let (res_unauth_use, _) = @http.post(
      "\{base}/api/stats/tools/json-formatter/use",
      "",
    )
    assert_eq(res_unauth_use.code, 401)

    // Invalid tool id -> 400
    let (res_bad, _) = @http.post(
      "\{base}/api/stats/tools/BAD!TOOL/use",
      "",
      headers=bearer_headers("dta_member_token"),
    )
    assert_eq(res_bad.code, 400)

    // Record usage across multiple users: json-formatter (3), csv-table-tool (2), rmb-uppercase (1)
    for _ in 0..<2 {
      let (r, _) = @http.post(
        "\{base}/api/stats/tools/json-formatter/use",
        "",
        headers=bearer_headers("dta_member_token"),
      )
      assert_eq(r.code, 200)
    }
    let (r_other, _) = @http.post(
      "\{base}/api/stats/tools/json-formatter/use",
      "",
      headers=bearer_headers("dta_other_token"),
    )
    assert_eq(r_other.code, 200)

    for _ in 0..<2 {
      let (r, _) = @http.post(
        "\{base}/api/stats/tools/csv-table-tool/use",
        "",
        headers=bearer_headers("dta_other_token"),
      )
      assert_eq(r.code, 200)
    }

    let (r_rmb, _) = @http.post(
      "\{base}/api/stats/tools/rmb-uppercase/use",
      "",
      headers=bearer_headers("dta_admin_token"),
    )
    assert_eq(r_rmb.code, 200)

    // Fetch top 2 popular tools and verify ranking order
    let (res_pop, body_pop) = @http.get(
      "\{base}/api/stats/popular?limit=2",
      headers=bearer_headers("dta_member_token"),
    )
    assert_eq(res_pop.code, 200)
    let obj = parse_obj(body_pop.text())
    match obj.get("items") {
      Some(Array(items)) => {
        assert_eq(items.length(), 2)
        match items[0] {
          Object(m) => {
            assert_eq(m.get("toolId"), Some(Json::string("json-formatter")))
            assert_eq(m.get("useCount"), Some(Json::number(3.0)))
          }
          _ => abort("expected stat object at index 0")
        }
        match items[1] {
          Object(m) => {
            assert_eq(m.get("toolId"), Some(Json::string("csv-table-tool")))
            assert_eq(m.get("useCount"), Some(Json::number(2.0)))
          }
          _ => abort("expected stat object at index 1")
        }
      }
      _ => abort("missing items array")
    }
  })
}
