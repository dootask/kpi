///|
fn make_test_user(is_admin~ : Bool = true) -> @shortlinks_server.AuthUser {
  {
    userid: 101,
    nickname: "测试管理员",
    email: "tester@example.com",
    userimg: "",
    is_admin,
    token: "test-token",
  }
}

///|
test "ssrf and protocol validation blocks private and non-http targets" {
  let ok = @shortlinks_server.validate_target_url(
    "https://example.com/landing?ref=1",
  )
  assert_eq(ok, "https://example.com/landing?ref=1")

  let bad_urls = [
    "javascript:alert(1)",
    "file:///etc/passwd",
    "ftp://example.com/a",
    "http://localhost:8080/admin",
    "http://127.0.0.1/secret",
    "http://169.254.169.254/latest/meta-data/",
    "http://10.0.0.5/internal",
    "http://192.168.1.1/router",
  ]
  for u in bad_urls {
    let blocked = try {
      let _ = @shortlinks_server.validate_target_url(u)
      false
    } catch {
      _ => true
    }
    assert_true(blocked)
  }
}

///|
test "user agent and referer parser classifies device os browser" {
  let (d1, o1, b1) = @shortlinks_server.parse_user_agent(
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.45",
  )
  assert_eq(d1, "Mobile")
  assert_eq(o1, "iOS")
  assert_eq(b1, "WeChat")

  let (d2, o2, b2) = @shortlinks_server.parse_user_agent(
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  )
  assert_eq(d2, "Desktop")
  assert_eq(o2, "macOS")
  assert_eq(b2, "Chrome")

  let (d3, o3, _) = @shortlinks_server.parse_user_agent(
    "Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1",
  )
  assert_eq(d3, "Tablet")
  assert_eq(o3, "iOS")

  assert_eq(
    @shortlinks_server.parse_referer_host("https://mp.weixin.qq.com/s/abc"),
    "mp.weixin.qq.com",
  )
  assert_eq(@shortlinks_server.parse_referer_host(""), "Direct")
}

///|
test "store CRUD, round-robin live QR, passcode, limits, analytics and CSV" {
  let store = @shortlinks_server.Store::open(":memory:", skip_seed=true)
  defer store.close()
  let user = make_test_user()

  // Create redirect link with passcode and max clicks
  let created = store.create_link(
    "sl-1",
    "promo-a",
    {
      title: "促销活动 A",
      code: "promo-a",
      mode: "redirect",
      routing_mode: "direct",
      target_url: "https://example.com/a?utm_source=wechat",
      device_rules: @shortlinks_server.DeviceRules::default(),
      ab_variants: [],
      group_name: "营销",
      tags: ["促销", "微信"],
      enabled: true,
      passcode: "secret99",
      clear_passcode: false,
      starts_at: "",
      expires_at: "",
      max_clicks: 2,
      rotation_mode: "manual",
      announcement: "",
      qr_style: @shortlinks_server.QrStyle::default(),
      note: "",
      live_items: [],
      has_live_items: false,
    },
    user,
  )
  assert_eq(created.code, "promo-a")
  assert_true(
    @shortlinks_server.verify_passcode_hash(created.passcode_hash, "secret99"),
  )
  assert_false(
    @shortlinks_server.verify_passcode_hash(created.passcode_hash, "wrong"),
  )

  // Duplicate code rejected with Conflict
  let dup_err = try {
    let _ = store.create_link(
      "sl-dup",
      "PROMO-A",
      {
        title: "重复",
        code: "PROMO-A",
        mode: "redirect",
        routing_mode: "direct",
        target_url: "https://example.com/b",
        device_rules: @shortlinks_server.DeviceRules::default(),
        ab_variants: [],
        group_name: "",
        tags: [],
        enabled: true,
        passcode: "",
        clear_passcode: false,
        starts_at: "",
        expires_at: "",
        max_clicks: 0,
        rotation_mode: "manual",
        announcement: "",
        qr_style: @shortlinks_server.QrStyle::default(),
        note: "",
        live_items: [],
        has_live_items: false,
      },
      user,
    )
    false
  } catch {
    @plugin_kit.Conflict(_, _) => true
    _ => false
  }
  assert_true(dup_err)

  // Update target URL and verify revision history recorded
  let updated = store.update_link(
    "sl-1",
    {
      title: "促销活动 A",
      code: "promo-a",
      mode: "redirect",
      routing_mode: "direct",
      target_url: "https://example.com/a-v2",
      device_rules: @shortlinks_server.DeviceRules::default(),
      ab_variants: [],
      group_name: "营销",
      tags: ["促销"],
      enabled: true,
      passcode: "",
      clear_passcode: false,
      starts_at: "",
      expires_at: "",
      max_clicks: 2,
      rotation_mode: "manual",
      announcement: "",
      qr_style: @shortlinks_server.QrStyle::default(),
      note: "",
      live_items: [],
      has_live_items: false,
    },
    user,
    "hist-2",
  )
  assert_eq(updated.target_url, "https://example.com/a-v2")
  assert_true(
    @shortlinks_server.verify_passcode_hash(updated.passcode_hash, "secret99"),
  )
  let hist = store.list_history("sl-1")
  assert_eq(hist.length(), 2)

  // Record 2 clicks -> reaches max_clicks limit
  let meta : @shortlinks_server.ClickMeta = {
    device_type: "Mobile",
    os_name: "iOS",
    browser_name: "WeChat",
    referer_host: "mp.weixin.qq.com",
    utm_source: "wechat",
    utm_medium: "poster",
    utm_campaign: "spring",
    utm_term: "",
    utm_content: "",
    is_bot: false,
  }
  store.record_click("ck-1", "sl-1", "", meta)
  store.record_click("ck-2", "sl-1", "", meta)
  let reloaded = store.get_link_by_id("sl-1").unwrap()
  assert_eq(reloaded.click_count, 2)
  assert_eq(
    @shortlinks_server.compute_link_status(reloaded, @plugin_kit.now_ms()),
    "limit_reached",
  )

  // Live QR round-robin test
  let live = store.create_link(
    "sl-live",
    "cs-qr",
    {
      title: "客服活码",
      code: "cs-qr",
      mode: "live_qr",
      routing_mode: "direct",
      target_url: "",
      device_rules: @shortlinks_server.DeviceRules::default(),
      ab_variants: [],
      group_name: "客服",
      tags: ["轮询"],
      enabled: true,
      passcode: "",
      clear_passcode: false,
      starts_at: "",
      expires_at: "",
      max_clicks: 0,
      rotation_mode: "round_robin",
      announcement: "欢迎咨询",
      qr_style: @shortlinks_server.QrStyle::default(),
      note: "",
      live_items: [
        {
          id: "it-1",
          label: "客服 A",
          subtitle: "",
          qr_image_url: "/apps/shortlinks/api/public/sample-qr/east",
          target_url: "https://example.com/a",
          cta_text: "咨询 A",
          enabled: true,
          is_active: true,
          max_scans: 0,
        },
        {
          id: "it-2",
          label: "客服 B",
          subtitle: "",
          qr_image_url: "/apps/shortlinks/api/public/sample-qr/south",
          target_url: "https://example.com/b",
          cta_text: "咨询 B",
          enabled: true,
          is_active: false,
          max_scans: 0,
        },
      ],
      has_live_items: true,
    },
    user,
  )
  let (pick1_opt, full1) = store.select_live_item(live, advance=true)
  assert_false(full1)
  assert_eq(pick1_opt.unwrap().label, "客服 A")
  let live2 = store.get_link_by_id("sl-live").unwrap()
  let (pick2_opt, full2) = store.select_live_item(live2, advance=true)
  assert_false(full2)
  assert_eq(pick2_opt.unwrap().label, "客服 B")

  // Analytics & CSV export
  let analytics = store.get_analytics(link_id="sl-1", days=7)
  assert_eq(analytics.total_clicks, 2)
  assert_eq(analytics.daily.length(), 7)
  assert_eq(analytics.hourly.length(), 24)
  assert_eq(analytics.devices[0].name, "Mobile")

  let csv = store.export_clicks_csv(link_id="sl-1")
  assert_true(csv.contains("promo-a"))
  assert_true(csv.contains("WeChat"))
}

///|
test "seed initializes 8 realistic links including smart routing demos and analytics" {
  let store = @shortlinks_server.Store::open(":memory:", skip_seed=false)
  defer store.close()
  let links = store.list_links()
  assert_eq(links.length(), 8)
  for l in links {
    if l.expires_at != "" {
      assert_true(l.expires_at.has_prefix("20"))
    }
  }
  let csv_seed = store.export_clicks_csv()
  assert_true(csv_seed.contains("202"))
  assert_true(csv_seed.contains("IsBot"))
  let analytics = store.get_analytics(days=14)
  assert_true(analytics.total_clicks >= 120)
  assert_true(analytics.bot_clicks > 0)
  assert_true(analytics.top_links.length() >= 4)

  // Bot filter reduces period clicks by bot_clicks
  let human_only = store.get_analytics(days=14, exclude_bots=true)
  assert_eq(human_only.period_clicks + analytics.bot_clicks, analytics.period_clicks)
}

///|
async test "http router serves 302 redirect, passcode gate, and auth guard" {
  let tmp_dir = "/tmp/shortlinks-test-\{@plugin_kit.now_ms()}"
  @fs.mkdir(tmp_dir, permission=0o755, recursive=true, allow_exist=true)
  let cfg : @shortlinks_server.AppConfig = {
    db_path: ":memory:",
    uploads_dir: tmp_dir + "/uploads",
    static_dir: tmp_dir + "/public",
    dootask_server: "http://127.0.0.1:9",
    app_id: "shortlinks",
    app_secret: "",
    admin_user_ids: [],
    skip_seed: false,
    version: @shortlinks_server.APP_VERSION,
    dev_bypass_auth: false,
  }
  let app = @shortlinks_server.AppState::init(cfg)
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
  let port = srv.addr.port()
  let base = "http://127.0.0.1:\{port}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))
    defer {
      srv.close()
      app.close()
    }

    // 1. Health check
    let (h_res, h_body) = @http.get("\{base}/api/health")
    assert_eq(h_res.code, 200)
    assert_true(h_body.text().contains("shortlinks"))

    // 2. Auth guard rejects missing bearer token
    let (u_res, _) = @http.get("\{base}/api/links")
    assert_eq(u_res.code, 401)

    // 3. Authenticated list links
    let auth_h : Map[@http.CaseInsensitiveString, String] = Map([])
    auth_h["Authorization"] = "Bearer valid-token"
    let (l_res, l_body) = @http.get("\{base}/api/links", headers=auth_h)
    assert_eq(l_res.code, 200)
    assert_true(l_body.text().contains("launch-2026"))

    // 4. Direct 302 redirect on /r/launch-2026
    let client = @http.Client(base)
    defer client.close()
    client.request(@http.Get, "/r/launch-2026")
    let r_res = client.end_request()
    let _ = client.read_all()
    assert_eq(r_res.code, 302)
    let loc = match r_res.headers.get("location") {
      Some(v) => v
      None => ""
    }
    assert_true(loc.has_prefix("https://example.com/launch-2026"))

    // 5. Public passcode-protected link requires passcode, rejects wrong, unlocks on 2026
    let (p_res, p_body) = @http.get("\{base}/api/public/links/partner-deck")
    assert_eq(p_res.code, 200)
    assert_true(p_body.text().contains("passcode_required"))
    assert_false(p_body.text().contains("partner-deck-2026"))

    let (w_res, _) = @http.post(
      "\{base}/api/public/links/partner-deck/verify",
      "{\"passcode\":\"wrong\"}",
    )
    assert_eq(w_res.code, 403)

    let (ok_res, ok_body) = @http.post(
      "\{base}/api/public/links/partner-deck/verify",
      "{\"passcode\":\"2026\"}",
    )
    assert_eq(ok_res.code, 200)
    assert_true(ok_body.text().contains("partner-deck-2026"))

    // 6. Public live QR returns active card
    let (qr_res, qr_body) = @http.get("\{base}/api/public/links/vip-support")
    assert_eq(qr_res.code, 200)
    assert_true(qr_body.text().contains("activeItem"))
  })
}

///|
test "live QR cap auto-failover switches to backup card and marks all_cards_full" {
  let store = @shortlinks_server.Store::open(":memory:", skip_seed=true)
  defer store.close()
  let user = make_test_user()

  let live = store.create_link(
    "sl-cap",
    "cs-cap",
    {
      title: "满额自动切客服活码",
      code: "cs-cap",
      mode: "live_qr",
      routing_mode: "direct",
      target_url: "https://example.com/fallback-support",
      device_rules: @shortlinks_server.DeviceRules::default(),
      ab_variants: [],
      group_name: "客服",
      tags: ["满额切换"],
      enabled: true,
      passcode: "",
      clear_passcode: false,
      starts_at: "",
      expires_at: "",
      max_clicks: 0,
      rotation_mode: "manual",
      announcement: "",
      qr_style: @shortlinks_server.QrStyle::default(),
      note: "",
      live_items: [
        {
          id: "cap-a",
          label: "客服一号",
          subtitle: "",
          qr_image_url: "/apps/shortlinks/api/public/sample-qr/east",
          target_url: "",
          cta_text: "",
          enabled: true,
          is_active: true,
          max_scans: 2,
        },
        {
          id: "cap-b",
          label: "备用客服二号",
          subtitle: "",
          qr_image_url: "/apps/shortlinks/api/public/sample-qr/south",
          target_url: "",
          cta_text: "",
          enabled: true,
          is_active: false,
          max_scans: 1,
        },
      ],
      has_live_items: true,
    },
    user,
  )

  let meta : @shortlinks_server.ClickMeta = {
    device_type: "Mobile",
    os_name: "iOS",
    browser_name: "WeChat",
    referer_host: "Direct",
    utm_source: "",
    utm_medium: "",
    utm_campaign: "",
    utm_term: "",
    utm_content: "",
    is_bot: false,
  }

  // Scan 1 -> cap-a (1/2)
  let (s1, f1) = store.select_live_item(live, advance=true)
  assert_false(f1)
  assert_eq(s1.unwrap().id, "cap-a")
  store.record_click("ck-cap-1", "sl-cap", "cap-a", meta)

  // Scan 2 -> cap-a (2/2 -> eagerly promotes cap-b)
  let r2 = store.get_link_by_id("sl-cap").unwrap()
  let (s2, f2) = store.select_live_item(r2, advance=true)
  assert_false(f2)
  assert_eq(s2.unwrap().id, "cap-a")
  store.record_click("ck-cap-2", "sl-cap", "cap-a", meta)

  // Now cap-a is full -> risk low_cards triggers (only 1 backup card left)
  let r3 = store.get_link_by_id("sl-cap").unwrap()
  let risks3 = @shortlinks_server.compute_link_risks(r3, @plugin_kit.now_ms())
  assert_true(risks3.contains("low_cards"))

  // Scan 3 -> seamlessly switches to cap-b (1/1)
  let (s3, f3) = store.select_live_item(r3, advance=true)
  assert_false(f3)
  assert_eq(s3.unwrap().id, "cap-b")
  store.record_click("ck-cap-3", "sl-cap", "cap-b", meta)

  // Scan 4 -> all cards full!
  let r4 = store.get_link_by_id("sl-cap").unwrap()
  let (s4, f4) = store.select_live_item(r4, advance=true)
  assert_true(f4)
  assert_true(s4 is None)

  // Auto failover recorded in history
  let hist = store.list_history("sl-cap")
  let mut found_failover = false
  for h in hist {
    if h.action == "auto_failover" {
      found_failover = true
    }
  }
  assert_true(found_failover)
}

///|
test "idempotent SQLite migration upgrades legacy v0.1.0 schema without losing data" {
  let db_path = "/tmp/shortlinks-legacy-mig-\{@plugin_kit.now_ms()}.db"
  {
    let conn = @sqlite3.Connection::open(db_path)
    defer { conn.close() catch { _ => () } }
    let legacy_sql =
      #|CREATE TABLE links (
      #|  id TEXT PRIMARY KEY,
      #|  code TEXT NOT NULL UNIQUE,
      #|  title TEXT NOT NULL,
      #|  mode TEXT NOT NULL DEFAULT 'redirect',
      #|  target_url TEXT NOT NULL DEFAULT '',
      #|  group_name TEXT NOT NULL DEFAULT '',
      #|  tags_json TEXT NOT NULL DEFAULT '[]',
      #|  enabled INTEGER NOT NULL DEFAULT 1,
      #|  passcode_hash TEXT NOT NULL DEFAULT '',
      #|  starts_at TEXT NOT NULL DEFAULT '',
      #|  expires_at TEXT NOT NULL DEFAULT '',
      #|  max_clicks INTEGER NOT NULL DEFAULT 0,
      #|  click_count INTEGER NOT NULL DEFAULT 5,
      #|  rotation_mode TEXT NOT NULL DEFAULT 'manual',
      #|  rotation_cursor INTEGER NOT NULL DEFAULT 0,
      #|  announcement TEXT NOT NULL DEFAULT '',
      #|  qr_style_json TEXT NOT NULL DEFAULT '{}',
      #|  note TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_by_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|CREATE TABLE live_items (
      #|  id TEXT PRIMARY KEY,
      #|  link_id TEXT NOT NULL,
      #|  sort_order INTEGER NOT NULL DEFAULT 0,
      #|  label TEXT NOT NULL DEFAULT '',
      #|  subtitle TEXT NOT NULL DEFAULT '',
      #|  qr_image_url TEXT NOT NULL DEFAULT '',
      #|  target_url TEXT NOT NULL DEFAULT '',
      #|  cta_text TEXT NOT NULL DEFAULT '',
      #|  enabled INTEGER NOT NULL DEFAULT 1,
      #|  is_active INTEGER NOT NULL DEFAULT 0,
      #|  scan_count INTEGER NOT NULL DEFAULT 3,
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE TABLE click_events (
      #|  id TEXT PRIMARY KEY,
      #|  link_id TEXT NOT NULL,
      #|  live_item_id TEXT NOT NULL DEFAULT '',
      #|  clicked_at_ms INTEGER NOT NULL,
      #|  clicked_date TEXT NOT NULL,
      #|  clicked_hour INTEGER NOT NULL,
      #|  device_type TEXT NOT NULL DEFAULT 'Desktop',
      #|  os_name TEXT NOT NULL DEFAULT 'Other',
      #|  browser_name TEXT NOT NULL DEFAULT 'Other',
      #|  referer_host TEXT NOT NULL DEFAULT 'Direct',
      #|  utm_source TEXT NOT NULL DEFAULT '',
      #|  utm_medium TEXT NOT NULL DEFAULT '',
      #|  utm_campaign TEXT NOT NULL DEFAULT '',
      #|  utm_term TEXT NOT NULL DEFAULT '',
      #|  utm_content TEXT NOT NULL DEFAULT ''
      #|);
      #|INSERT INTO links (id, code, title, mode, target_url, created_at, updated_at)
      #|VALUES ('sl-legacy-1', 'legacy-code', '旧版重要短链', 'redirect', 'https://example.com/legacy', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
    let mut rem : StringView = legacy_sql[:]
    while true {
      match conn.prepare_next(rem) {
        None => break
        Some((stmt, rest)) => {
          while stmt.step() { () }
          stmt.finalize()
          rem = rest
        }
      }
    }
  }

  // Open upgraded store twice to verify full idempotency and zero data loss
  let store1 = @shortlinks_server.Store::open(db_path, skip_seed=false)
  let legacy = store1.get_link_by_code("legacy-code").unwrap()
  assert_eq(legacy.title, "旧版重要短链")
  assert_eq(legacy.click_count, 5)
  assert_eq(legacy.routing_mode, "direct")
  assert_eq(legacy.health_status, "unknown")
  // Idempotent r2 demos added alongside legacy row
  assert_true(store1.get_link_by_code("app-download") is Some(_))
  assert_true(store1.get_link_by_code("ab-landing") is Some(_))
  store1.close()

  // Reopen again to confirm re-running migration does not error or duplicate
  let store2 = @shortlinks_server.Store::open(db_path, skip_seed=false)
  assert_eq(store2.list_links().length(), 3)
  store2.close()
}

///|
async test "http router device routing, A/B split, CSV batch import, health check, alerts, and bot filter" {
  let tmp_dir = "/tmp/shortlinks-r2-test-\{@plugin_kit.now_ms()}"
  @fs.mkdir(tmp_dir, permission=0o755, recursive=true, allow_exist=true)
  let cfg : @shortlinks_server.AppConfig = {
    db_path: ":memory:",
    uploads_dir: tmp_dir + "/uploads",
    static_dir: tmp_dir + "/public",
    dootask_server: "http://127.0.0.1:9",
    app_id: "shortlinks",
    app_secret: "",
    admin_user_ids: [],
    skip_seed: false,
    version: @shortlinks_server.APP_VERSION,
    dev_bypass_auth: false,
  }
  let app = @shortlinks_server.AppState::init(cfg)
  app.set_auth_hook(
    Some(fn(tok) {
      if tok == "valid-token" {
        Some(make_test_user())
      } else {
        None
      }
    }),
  )
  app.set_health_check_hook(
    Some(fn(url) {
      if url.contains("broken") {
        ("broken", 404, "HTTP 404")
      } else {
        ("ok", 200, "")
      }
    }),
  )

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  let port = srv.addr.port()
  let base = "http://127.0.0.1:\{port}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))
    defer {
      srv.close()
      app.close()
    }

    let auth_h : Map[@http.CaseInsensitiveString, String] = Map([])
    auth_h["Authorization"] = "Bearer valid-token"

    // 1. Device routing 302 by User-Agent (iOS vs Android vs Desktop)
    {
      let client = @http.Client(base)
      defer client.close()
      let h : Map[@http.CaseInsensitiveString, String] = Map([])
      h["User-Agent"] = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) Mobile/15E148"
      client.request(@http.Get, "/r/app-download", extra_headers=h)
      let res = client.end_request()
      let _ = client.read_all()
      assert_eq(res.code, 302)
      assert_eq(res.headers.get("location").unwrap(), "https://apps.apple.com/app/id000000000")
    }
    {
      let client = @http.Client(base)
      defer client.close()
      let h : Map[@http.CaseInsensitiveString, String] = Map([])
      h["User-Agent"] = "Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Safari/537.36"
      client.request(@http.Get, "/r/app-download", extra_headers=h)
      let res = client.end_request()
      let _ = client.read_all()
      assert_eq(res.code, 302)
      assert_eq(res.headers.get("location").unwrap(), "https://play.google.com/store/apps/details?id=com.example.app")
    }
    {
      let client = @http.Client(base)
      defer client.close()
      let h : Map[@http.CaseInsensitiveString, String] = Map([])
      h["User-Agent"] = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/126.0.0.0"
      client.request(@http.Get, "/r/app-download", extra_headers=h)
      let res = client.end_request()
      let _ = client.read_all()
      assert_eq(res.code, 302)
      assert_eq(res.headers.get("location").unwrap(), "https://example.com/download/desktop")
    }

    // 2. A/B Split 302 + bot hit + variant analytics & excludeBots filter
    {
      let client = @http.Client(base)
      defer client.close()
      let h : Map[@http.CaseInsensitiveString, String] = Map([])
      h["User-Agent"] = "Googlebot/2.1 (+http://www.google.com/bot.html)"
      client.request(@http.Get, "/r/ab-landing", extra_headers=h)
      let res = client.end_request()
      let _ = client.read_all()
      assert_eq(res.code, 302)
      let loc = res.headers.get("location").unwrap()
      assert_true(loc == "https://example.com/signup-a" || loc == "https://example.com/signup-b")
    }
    let (ab_all_res, ab_all_body) = @http.get(
      "\{base}/api/links/sl-seed-ab/analytics?days=14",
      headers=auth_h,
    )
    assert_eq(ab_all_res.code, 200)
    let ab_text = ab_all_body.text()
    assert_true(ab_text.contains("\"variants\""))
    assert_true(ab_text.contains("var-a"))
    assert_true(ab_text.contains("var-b"))

    let (ab_nobot_res, ab_nobot_body) = @http.get(
      "\{base}/api/links/sl-seed-ab/analytics?days=14&excludeBots=1",
      headers=auth_h,
    )
    assert_eq(ab_nobot_res.code, 200)
    assert_true(ab_nobot_body.text().contains("\"excludeBots\":true"))

    // 3. CSV batch import: valid rows + SSRF blocked row + duplicate code conflict
    let csv_body = "{\"csv\":\"title,code,target_url,group_name,tags,utm_source,utm_medium,utm_campaign\\n批量活动1,batch-ok-1,https://example.com/b1,批量测试,标签1|标签2,wechat,qr,camp1\\n死链测试,batch-broken,https://example.com/broken-page,批量测试,,,\\n内网拦截,batch-ssrf,http://127.0.0.1/admin,安全测试,,,\\n重复短码,batch-ok-1,https://example.com/dup,冲突测试,,,\"}"
    let (batch_res, batch_body) = @http.post(
      "\{base}/api/links/batch",
      csv_body,
      headers=auth_h,
    )
    assert_eq(batch_res.code, 200)
    let btxt = batch_body.text()
    assert_true(btxt.contains("\"createdCount\":2"))
    assert_true(btxt.contains("\"failedCount\":2"))
    assert_true(btxt.contains("SSRF_BLOCKED"))
    assert_true(btxt.contains("DUPLICATE_IN_BATCH"))

    // 4. Health check marks batch-broken as broken and triggers risk alert
    let (hc_res, hc_body) = @http.post(
      "\{base}/api/links/check-health",
      "{}",
      headers=auth_h,
    )
    assert_eq(hc_res.code, 200)
    assert_true(hc_body.text().contains("\"broken\":1"))

    // 5. Risk alerts summary and ?risk=broken filter on GET /api/links
    let (rk_res, rk_body) = @http.get(
      "\{base}/api/links?risk=broken",
      headers=auth_h,
    )
    assert_eq(rk_res.code, 200)
    let rk_txt = rk_body.text()
    assert_true(rk_txt.contains("\"brokenCount\":1"))
    assert_true(rk_txt.contains("batch-broken"))
    assert_false(rk_txt.contains("launch-2026"))
  })
}

///|
fn assert_valid_search_entry(entry_json : Json) -> Unit raise {
  let allowed_tones = ["success", "danger", "warning", "info", "muted"]
  match entry_json {
    Object(obj) => {
      match obj.get("id") {
        Some(String(s)) => assert_true(s != "")
        _ => fail("entry.id must be non-empty string")
      }
      match obj.get("title") {
        Some(String(s)) => assert_true(s != "")
        _ => fail("entry.title must be non-empty string")
      }
      match obj.get("desc") {
        Some(String(s)) => {
          assert_true(s != "")
          assert_false(s.contains("\n"))
          assert_false(s.contains("\r"))
        }
        _ => fail("entry.desc must be plain non-empty string")
      }
      match obj.get("activity") {
        Some(String(_)) => ()
        _ => fail("entry.activity must be string")
      }
      match obj.get("icon") {
        Some(String(s)) => assert_eq(s, "")
        _ => fail("entry.icon must be empty string")
      }
      match obj.get("tags") {
        Some(Array(tags)) => {
          assert_true(tags.length() <= 3)
          for tg in tags {
            match tg {
              Object(tm) => {
                match tm.get("name") {
                  Some(String(n)) => assert_true(n != "")
                  _ => fail("tag.name must be non-empty string")
                }
                match tm.get("tone") {
                  Some(String(tone)) => assert_true(allowed_tones.contains(tone))
                  _ => fail("tag.tone must be valid tone")
                }
              }
              _ => fail("tag must be object")
            }
          }
        }
        _ => fail("entry.tags must be array")
      }
      match obj.get("open") {
        Some(Object(open_obj)) => {
          match open_obj.get("key") {
            Some(String(k)) => assert_eq(k, "home")
            _ => fail("open.key must be 'home'")
          }
          match open_obj.get("query") {
            Some(Object(qm)) => {
              assert_true(qm.contains("link_id"))
              assert_true(qm.contains("code"))
              assert_true(qm.contains("tab"))
              for _k, v in qm {
                match v {
                  String(_) | Number(_, ..) | True | False => ()
                  _ => fail("open.query values must be flat primitives")
                }
              }
            }
            _ => fail("open.query must be object")
          }
        }
        _ => fail("entry.open must be object")
      }
    }
    _ => fail("entry must be JSON object")
  }
}

///|
async test "federated unified-search: 401 auth, empty term, entities, pagination, visibility, i18n tags & open.query" {
  let tmp_dir = "/tmp/shortlinks-search-test-\{@plugin_kit.now_ms()}"
  @fs.mkdir(tmp_dir, permission=0o755, recursive=true, allow_exist=true)
  let cfg : @shortlinks_server.AppConfig = {
    db_path: ":memory:",
    uploads_dir: tmp_dir + "/uploads",
    static_dir: tmp_dir + "/public",
    dootask_server: "http://127.0.0.1:9",
    app_id: "shortlinks",
    app_secret: "",
    admin_user_ids: [],
    skip_seed: false,
    version: @shortlinks_server.APP_VERSION,
    dev_bypass_auth: false,
  }
  let app = @shortlinks_server.AppState::init(cfg)
  let admin_user : @shortlinks_server.AuthUser = {
    userid: 101,
    nickname: "管理员",
    email: "admin@example.com",
    userimg: "",
    is_admin: true,
    token: "admin-token",
  }
  let member_user : @shortlinks_server.AuthUser = {
    userid: 202,
    nickname: "普通成员",
    email: "member@example.com",
    userimg: "",
    is_admin: false,
    token: "member-token",
  }
  app.set_auth_hook(
    Some(fn(tok) {
      if tok == "admin-token" {
        Some(admin_user)
      } else if tok == "member-token" {
        Some(member_user)
      } else {
        None
      }
    }),
  )
  app.set_health_check_hook(
    Some(fn(url) {
      if url.contains("launch-2026") {
        ("broken", 502, "HTTP 502")
      } else {
        ("ok", 200, "")
      }
    }),
  )

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  let port = srv.addr.port()
  let base = "http://127.0.0.1:\{port}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))
    defer {
      srv.close()
      app.close()
    }

    let admin_h : Map[@http.CaseInsensitiveString, String] = Map([])
    admin_h["Authorization"] = "Bearer admin-token"
    let member_h : Map[@http.CaseInsensitiveString, String] = Map([])
    member_h["Authorization"] = "Bearer member-token"
    let en_h : Map[@http.CaseInsensitiveString, String] = Map([])
    en_h["Authorization"] = "Bearer member-token"
    en_h["Accept-Language"] = "en-US,en;q=0.9"
    let zh_h : Map[@http.CaseInsensitiveString, String] = Map([])
    zh_h["Authorization"] = "Bearer member-token"
    zh_h["Accept-Language"] = "zh-CN,zh;q=0.9"

    // 1. 401 Unauthenticated (missing and invalid bearer)
    let (r401_a, _) = @http.get("\{base}/api/unified-search?term=launch")
    assert_eq(r401_a.code, 401)
    let bad_h : Map[@http.CaseInsensitiveString, String] = Map([])
    bad_h["Authorization"] = "Bearer invalid-token"
    let (r401_b, _) = @http.get(
      "\{base}/api/unified-search?term=launch",
      headers=bad_h,
    )
    assert_eq(r401_b.code, 401)

    // 2. Empty / whitespace term returns empty paginated envelope
    let (r_empty, b_empty) = @http.get(
      "\{base}/api/unified-search?term=%20%20&limit=10",
      headers=member_h,
    )
    assert_eq(r_empty.code, 200)
    match @json.parse(b_empty.text()) {
      Object(obj) => {
        match obj.get("entries") {
          Some(Array(arr)) => assert_eq(arr.length(), 0)
          _ => fail("entries must be array")
        }
        assert_eq(obj.get("isPaginated"), Some(Json::boolean(false)))
        assert_eq(obj.get("cursor"), Some(Json::null()))
      }
      _ => fail("response must be object")
    }

    // 3. `q` fallback when `term` is omitted or empty + short link hit
    let (r_q1, b_q1) = @http.get(
      "\{base}/api/unified-search?q=launch-2026",
      headers=zh_h,
    )
    assert_eq(r_q1.code, 200)
    let t_q1 = b_q1.text()
    assert_true(t_q1.contains("link:sl-seed-1"))
    assert_true(t_q1.contains("2026 春季新品发布会官网"))
    assert_true(t_q1.contains("\"短链\""))
    assert_true(t_q1.contains("\"运行中\""))
    assert_true(t_q1.contains("\"link_id\":\"sl-seed-1\""))
    assert_true(t_q1.contains("\"code\":\"launch-2026\""))

    // `term=&q=...` fallback hits live QR code
    let (r_q2, b_q2) = @http.get(
      "\{base}/api/unified-search?term=&q=vip-support",
      headers=zh_h,
    )
    assert_eq(r_q2.code, 200)
    let t_q2 = b_q2.text()
    assert_true(t_q2.contains("live_qr:sl-seed-2"))
    assert_true(t_q2.contains("\"活码\""))
    assert_true(t_q2.contains("华东区顾问"))

    // 4. Live QR landing card label search + Chinese/English Accept-Language tag localization
    let (r_live_en, b_live_en) = @http.get(
      "\{base}/api/unified-search?term=%E6%9E%97%E6%99%93%E6%98%8E",
      headers=en_h,
    )
    assert_eq(r_live_en.code, 200)
    let t_live_en = b_live_en.text()
    assert_true(t_live_en.contains("live_qr:sl-seed-2"))
    assert_true(t_live_en.contains("\"Live QR\""))
    assert_true(t_live_en.contains("\"Active\""))

    // Search hits smart-routing sub-fields (device rules + A/B variants)
    let (r_dev, b_dev) = @http.get(
      "\{base}/api/unified-search?term=apps.apple.com",
      headers=en_h,
    )
    assert_eq(r_dev.code, 200)
    assert_true(b_dev.text().contains("link:sl-seed-device"))
    assert_true(b_dev.text().contains("\"Short Link\""))

    let (r_ab, b_ab) = @http.get(
      "\{base}/api/unified-search?term=signup-b",
      headers=zh_h,
    )
    assert_eq(r_ab.code, 200)
    assert_true(b_ab.text().contains("link:sl-seed-ab"))

    // Disabled link shows muted status tag in both locales
    let (r_dis, b_dis) = @http.get(
      "\{base}/api/unified-search?term=winter-archive",
      headers=en_h,
    )
    assert_eq(r_dis.code, 200)
    assert_true(b_dis.text().contains("\"Disabled\""))
    assert_true(b_dis.text().contains("\"muted\""))

    // 5. Broken link health tag uses danger tone
    let (hc_res, _) = @http.post(
      "\{base}/api/links/sl-seed-1/check-health",
      "{}",
      headers=admin_h,
    )
    assert_eq(hc_res.code, 200)
    let (r_brk, b_brk) = @http.get(
      "\{base}/api/unified-search?term=launch-2026",
      headers=en_h,
    )
    assert_eq(r_brk.code, 200)
    assert_true(b_brk.text().contains("\"Broken\""))
    assert_true(b_brk.text().contains("\"danger\""))

    // 6. Visibility boundaries & security:
    // Non-admin member sees workspace links (consistent with GET /api/links),
    // and passcode_hash is never searchable or leaked.
    let (r_mem, b_mem) = @http.get(
      "\{base}/api/unified-search?term=example.com&limit=50",
      headers=member_h,
    )
    assert_eq(r_mem.code, 200)
    let (r_adm, b_adm) = @http.get(
      "\{base}/api/unified-search?term=example.com&limit=50",
      headers=admin_h,
    )
    assert_eq(r_adm.code, 200)
    let all_ids : Array[String] = []
    match @json.parse(b_mem.text()) {
      Object(obj) =>
        match obj.get("entries") {
          Some(Array(arr)) => {
            assert_true(arr.length() >= 6)
            for item in arr {
              assert_valid_search_entry(item)
              match item {
                Object(em) =>
                  match em.get("id") {
                    Some(String(id)) => all_ids.push(id)
                    _ => ()
                  }
                _ => ()
              }
            }
          }
          _ => fail("entries must be array")
        }
      _ => fail("response must be object")
    }
    match @json.parse(b_adm.text()) {
      Object(obj) =>
        match obj.get("entries") {
          Some(Array(arr)) => assert_eq(arr.length(), all_ids.length())
          _ => fail("entries must be array")
        }
      _ => fail("response must be object")
    }

    // Passcode hash must never match or appear in output
    let p_hash = @shortlinks_server.hash_passcode("2026")
    let hash_prefix = p_hash[:12].to_owned()
    let (r_hash, b_hash) = @http.get(
      "\{base}/api/unified-search?term=\{hash_prefix}",
      headers=admin_h,
    )
    assert_eq(r_hash.code, 200)
    assert_false(b_hash.text().contains("partner-deck"))
    assert_false(b_mem.text().contains(hash_prefix))

    // 7. Pagination cursor walk & limit clamping
    let paged_ids : Array[String] = []
    let mut cursor = "0"
    let mut page_guard = 0
    while page_guard < 20 {
      page_guard += 1
      let (rp, bp) = @http.get(
        "\{base}/api/unified-search?term=example.com&limit=2&cursor=\{cursor}",
        headers=member_h,
      )
      assert_eq(rp.code, 200)
      match @json.parse(bp.text()) {
        Object(obj) => {
          match obj.get("entries") {
            Some(Array(arr)) => {
              assert_true(arr.length() <= 2)
              for item in arr {
                assert_valid_search_entry(item)
                match item {
                  Object(em) =>
                    match em.get("id") {
                      Some(String(id)) => {
                        assert_false(paged_ids.contains(id))
                        paged_ids.push(id)
                      }
                      _ => ()
                    }
                  _ => ()
                }
              }
            }
            _ => fail("entries must be array")
          }
          match obj.get("isPaginated") {
            Some(True) =>
              match obj.get("cursor") {
                Some(String(next_cur)) => {
                  assert_true(next_cur != "")
                  cursor = next_cur
                }
                _ => fail("isPaginated=true must return non-empty string cursor")
              }
            Some(False) => {
              assert_eq(obj.get("cursor"), Some(Json::null()))
              break
            }
            _ => fail("isPaginated must be bool")
          }
        }
        _ => fail("response must be object")
      }
    }
    assert_eq(paged_ids.length(), all_ids.length())

    // Out-of-bounds cursor returns empty + isPaginated=false + cursor=null
    let (r_oob, b_oob) = @http.get(
      "\{base}/api/unified-search?term=example.com&limit=10&cursor=999",
      headers=member_h,
    )
    assert_eq(r_oob.code, 200)
    match @json.parse(b_oob.text()) {
      Object(obj) => {
        match obj.get("entries") {
          Some(Array(arr)) => assert_eq(arr.length(), 0)
          _ => fail("entries must be array")
        }
        assert_eq(obj.get("isPaginated"), Some(Json::boolean(false)))
        assert_eq(obj.get("cursor"), Some(Json::null()))
      }
      _ => fail("response must be object")
    }

    // limit=0 clamps to 1
    let (r_clamp, b_clamp) = @http.get(
      "\{base}/api/unified-search?term=example.com&limit=0",
      headers=member_h,
    )
    assert_eq(r_clamp.code, 200)
    match @json.parse(b_clamp.text()) {
      Object(obj) =>
        match obj.get("entries") {
          Some(Array(arr)) => assert_eq(arr.length(), 1)
          _ => fail("entries must be array")
        }
      _ => fail("response must be object")
    }
  })
}
