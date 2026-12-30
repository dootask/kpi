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
fn test_agent() -> @helpdesk_server.AuthUser {
  {
    userid: 10,
    nickname: "坐席小王",
    email: "agent@local",
    avatar: "",
    is_agent: true,
    is_admin: true,
    token: "agent-token",
  }
}

///|
fn test_member() -> @helpdesk_server.AuthUser {
  {
    userid: 20,
    nickname: "普通员工小李",
    email: "member@local",
    avatar: "",
    is_agent: false,
    is_admin: false,
    token: "member-token",
  }
}

///|
fn build_multipart_body(
  boundary : String,
  field_name : String,
  filename : String,
  content_type : String,
  data : Bytes,
) -> Bytes {
  let head = "--\{boundary}\r\nContent-Disposition: form-data; name=\"\{field_name}\"; filename=\"\{filename}\"\r\nContent-Type: \{content_type}\r\n\r\n"
  let tail = "\r\n--\{boundary}--\r\n"
  let head_b = @utf8.encode(head)
  let tail_b = @utf8.encode(tail)
  let total = head_b.length() + data.length() + tail_b.length()
  let out : Array[Byte] = Array::make(total, b'\x00')
  let mut idx = 0
  for i in 0..<head_b.length() {
    out[idx] = head_b[i]
    idx += 1
  }
  for i in 0..<data.length() {
    out[idx] = data[i]
    idx += 1
  }
  for i in 0..<tail_b.length() {
    out[idx] = tail_b[i]
    idx += 1
  }
  Bytes::from_array(out)
}

///|
/// Minimal valid 1x1 PNG file bytes (starts with real PNG magic header).
fn minimal_png_bytes() -> Bytes {
  Bytes::from_array([
    b'\x89', b'\x50', b'\x4E', b'\x47', b'\x0D', b'\x0A', b'\x1A', b'\x0A',
    b'\x00', b'\x00', b'\x00', b'\x0D', b'\x49', b'\x48', b'\x44', b'\x52',
    b'\x00', b'\x00', b'\x00', b'\x01', b'\x00', b'\x00', b'\x00', b'\x01',
    b'\x08', b'\x06', b'\x00', b'\x00', b'\x00', b'\x1F', b'\x15', b'\xC4',
    b'\x89', b'\x00', b'\x00', b'\x00', b'\x0A', b'\x49', b'\x44', b'\x41',
    b'\x54', b'\x78', b'\x9C', b'\x63', b'\x00', b'\x01', b'\x00', b'\x00',
    b'\x05', b'\x00', b'\x01', b'\x0D', b'\x0A', b'\x2D', b'\xB4', b'\x00',
    b'\x00', b'\x00', b'\x00', b'\x49', b'\x45', b'\x4E', b'\x44', b'\xAE',
    b'\x42', b'\x60', b'\x82',
  ])
}

///|
async fn with_test_server(
  skip_seed~ : Bool = false,
  agent_user_ids~ : Array[Int32] = [10],
  run~ : async (
    @helpdesk_server.AppState,
    String,
    Array[(Int32, String)],
  ) -> Unit,
) -> Unit {
  let tmp = @fs.tmpdir(prefix="helpdesk_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })

  let sdir = "\{tmp}/public"
  let udir = "\{tmp}/uploads"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir("\{sdir}/assets", permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(udir, permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file(
    "\{sdir}/index.html",
    "<!doctype html><html><body>Helpdesk SPA</body></html>",
  )
  @fs.write_file("\{sdir}/assets/main.js", "console.log('helpdesk');")

  let config : @helpdesk_server.AppConfig = {
    db_path: "\{tmp}/helpdesk.db",
    uploads_dir: udir,
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "helpdesk",
    app_secret: "",
    agent_user_ids,
    skip_seed,
    dev_bypass_auth: false,
    version: @helpdesk_server.APP_VERSION,
  }
  let app = @helpdesk_server.AppState::init(config)
  defer app.close()

  let sent : Array[(Int32, String)] = []
  app.set_auth_hook(
    Some(tok => {
      if tok == "agent-token" {
        Some(test_agent())
      } else if tok == "member-token" {
        Some(test_member())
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
  app.set_badge_hook(Some((_, _) => ()))

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  defer srv.close()
  let base_url = "http://127.0.0.1:\{srv.addr.port()}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))
    run(app, base_url, sent)
  })
}

///|
test "SLA engine (ok/warning/breached/met) and status state machine" {
  let created_at = "2026-01-01T00:00:00.000Z"
  let base_ms = @plugin_kit.parse_iso_to_ms(created_at).unwrap()
  let high_policy = @helpdesk_server.default_sla_policy("high") // 60m FR / 480m Res
  let (fr_due, res_due) = @helpdesk_server.compute_sla_deadlines(
    created_at,
    high_policy,
  )

  // 10m elapsed -> 50m left -> ok
  let ok_sla = @helpdesk_server.evaluate_ticket_sla(
    "open",
    created_at,
    fr_due,
    None,
    res_due,
    None,
    now_ms=base_ms + 10L * 60_000L,
  )
  assert_eq(ok_sla.first_response, "ok")
  assert_eq(ok_sla.overall, "ok")

  // 50m elapsed -> 10m left (16.7% <= 20%) -> warning
  let warn_sla = @helpdesk_server.evaluate_ticket_sla(
    "open",
    created_at,
    fr_due,
    None,
    res_due,
    None,
    now_ms=base_ms + 50L * 60_000L,
  )
  assert_eq(warn_sla.first_response, "warning")
  assert_eq(warn_sla.overall, "warning")

  // 65m elapsed -> breached
  let breach_sla = @helpdesk_server.evaluate_ticket_sla(
    "open",
    created_at,
    fr_due,
    None,
    res_due,
    None,
    now_ms=base_ms + 65L * 60_000L,
  )
  assert_eq(breach_sla.first_response, "breached")
  assert_eq(breach_sla.overall, "breached")

  // Responded at 30m, resolved at 200m -> met
  let met_sla = @helpdesk_server.evaluate_ticket_sla(
    "resolved",
    created_at,
    fr_due,
    Some(@plugin_kit.format_iso_ms(base_ms + 30L * 60_000L)),
    res_due,
    Some(@plugin_kit.format_iso_ms(base_ms + 200L * 60_000L)),
    now_ms=base_ms + 220L * 60_000L,
  )
  assert_eq(met_sla.first_response, "met")
  assert_eq(met_sla.resolution, "met")
  assert_eq(met_sla.overall, "met")

  // Status transitions
  assert_true(@helpdesk_server.can_transition_status("open", "in_progress"))
  assert_true(@helpdesk_server.can_transition_status("resolved", "closed"))
  assert_true(@helpdesk_server.can_transition_status("closed", "open"))
  assert_false(
    @helpdesk_server.can_transition_status("closed", "pending_customer"),
  )
  assert_false(
    @helpdesk_server.can_transition_status("resolved", "pending_customer"),
  )
}

///|
test "role resolution, round-robin and least-loaded pickers" {
  // Configured agent list takes precedence
  assert_eq(@helpdesk_server.resolve_roles(10, ["user"], [10, 20]), (true, true))
  assert_eq(@helpdesk_server.resolve_roles(30, ["admin"], [10, 20]), (false, true))
  // Empty configured list falls back to sys admin
  assert_eq(@helpdesk_server.resolve_roles(99, ["admin"], []), (true, true))
  assert_eq(@helpdesk_server.resolve_roles(20, ["user"], []), (false, false))

  // Round-robin
  assert_eq(@helpdesk_server.pick_round_robin([30, 10, 20], None), Some(10))
  assert_eq(@helpdesk_server.pick_round_robin([30, 10, 20], Some(10)), Some(20))
  assert_eq(@helpdesk_server.pick_round_robin([30, 10, 20], Some(20)), Some(30))
  assert_eq(@helpdesk_server.pick_round_robin([30, 10, 20], Some(30)), Some(10))

  // Least-loaded with tie-break
  let loads : Map[Int32, Int32] = Map([])
  loads[10] = 3
  loads[20] = 1
  loads[30] = 1
  assert_eq(
    @helpdesk_server.pick_least_loaded([10, 20, 30], loads, None),
    Some(20),
  )
  assert_eq(
    @helpdesk_server.pick_least_loaded([10, 20, 30], loads, Some(20)),
    Some(30),
  )
}

///|
async test "HTTP security redlines: 401 without token, health 200, missing assets 404, SPA fallback" {
  with_test_server(run=(_app, base, _sent) => {
    // Health check 200
    let (h_res, h_body) = @http.get("\{base}/api/health")
    assert_eq(h_res.code, 200)
    let h_obj = parse_obj(h_body.text())
    assert_eq(@helpdesk_server.json_str(h_obj, "status", ""), "ok")
    assert_eq(@helpdesk_server.json_str(h_obj, "engine", ""), "moonbit-native")

    // Missing fingerprinted asset MUST return 404 (not index.html)
    let (miss_res, _) = @http.get("\{base}/assets/does-not-exist.js")
    assert_eq(miss_res.code, 404)
    let (miss_res2, _) = @http.get("\{base}/apps/helpdesk/assets/nope.css")
    assert_eq(miss_res2.code, 404)

    // Existing asset returns 200
    let (ok_asset, _) = @http.get("\{base}/assets/main.js")
    assert_eq(ok_asset.code, 200)

    // SPA routes return index.html 200
    let (spa_res, spa_body) = @http.get("\{base}/portal")
    assert_eq(spa_res.code, 200)
    assert_true(spa_body.text().contains("Helpdesk SPA"))

    // Every internal API endpoint MUST return 401 without Bearer token
    for path in [
      "/api/me",
      "/api/tickets",
      "/api/tickets/tkt_demo_1001",
      "/api/analytics",
      "/api/settings",
      "/api/queues",
      "/api/canned",
      "/api/faqs",
      "/api/tickets/export",
      "/api/dootask/projects",
      "/api/dootask/tasks",
    ] {
      let (r, _) = @http.get("\{base}\{path}")
      assert_eq(r.code, 401)
    }

    // POST internal endpoints without token -> 401
    let (p1, _) = @http.post(
      "\{base}/api/tickets",
      @utf8.encode("{\"title\":\"test\"}"),
      headers=json_headers(),
    )
    assert_eq(p1.code, 401)

    let (p2, _) = @http.post(
      "\{base}/api/exports",
      @utf8.encode("{\"filename\":\"a.xlsx\",\"contentBase64\":\"AA==\"}"),
      headers=json_headers(),
    )
    assert_eq(p2.code, 401)

    let (p3, _) = @http.post(
      "\{base}/api/settings/portal-logo",
      @utf8.encode(""),
    )
    assert_eq(p3.code, 401)

    // Invalid token -> 401
    let (bad_tok, _) = @http.get(
      "\{base}/api/me",
      headers=bearer_headers("invalid-tok"),
    )
    assert_eq(bad_tok.code, 401)
  })
}

///|
async test "ticket CRUD, public/private comment isolation, portal submission, CSAT, and permissions" {
  with_test_server(run=(_app, base, _sent) => {
    // 1. Public tracker on seeded HD-1001 hides internal comment
    let (pub_r, pub_b) = @http.get("\{base}/api/public/track/demo-track-1001")
    assert_eq(pub_r.code, 200)
    let pub_text = pub_b.text()
    assert_false(pub_text.contains("内部备注"))
    let pub_obj = parse_obj(pub_text)
    let pub_tk = match pub_obj.get("ticket") {
      Some(Object(m)) => m
      _ => abort("missing ticket")
    }
    let pub_cmts = match pub_tk.get("comments") {
      Some(Array(a)) => a
      _ => abort("missing comments")
    }
    assert_eq(pub_cmts.length(), 1)

    // 2. Agent sees both public and internal comments
    let (ag_r, ag_b) = @http.get(
      "\{base}/api/tickets/tkt_demo_1001",
      headers=bearer_headers("agent-token"),
    )
    assert_eq(ag_r.code, 200)
    let ag_obj = parse_obj(ag_b.text())
    let ag_cmts = match ag_obj.get("comments") {
      Some(Array(a)) => a
      _ => abort("missing comments")
    }
    assert_eq(ag_cmts.length(), 2)

    // 3. Regular member gets 403 on other's ticket & analytics, and 0 tickets on list
    let (m_det, _) = @http.get(
      "\{base}/api/tickets/tkt_demo_1001",
      headers=bearer_headers("member-token"),
    )
    assert_eq(m_det.code, 403)
    let (m_ana, _) = @http.get(
      "\{base}/api/analytics",
      headers=bearer_headers("member-token"),
    )
    assert_eq(m_ana.code, 403)
    let (m_lst, m_lst_b) = @http.get(
      "\{base}/api/tickets",
      headers=bearer_headers("member-token"),
    )
    assert_eq(m_lst.code, 200)
    assert_eq(@helpdesk_server.json_int(parse_obj(m_lst_b.text()), "total", -1), 0)

    // 4. Portal ticket creation -> internal note + public reply -> guest follow-up -> resolve -> CSAT
    let (cr_r, cr_b) = @http.post(
      "\{base}/api/public/portal",
      @utf8.encode(
        "{\"title\":\"外部客户无法登录客户端\",\"description\":\"输入正确密码后提示网络异常，已尝试切换网络。\",\"queueId\":\"q_account\",\"priority\":\"high\",\"requesterName\":\"赵客户\",\"requesterEmail\":\"zhao@client.example.com\"}",
      ),
      headers=json_headers(),
    )
    assert_eq(cr_r.code, 201)
    let cr_obj = parse_obj(cr_b.text())
    let ticket_no = @helpdesk_server.json_str(cr_obj, "ticketNo", "")
    let track_token = @helpdesk_server.json_str(cr_obj, "trackToken", "")
    assert_true(ticket_no.has_prefix("HD-"))
    assert_true(track_token.length() >= 12)

    // Agent adds internal note + public reply
    let (n_r, _) = @http.post(
      "\{base}/api/tickets/\{ticket_no}/comments",
      @utf8.encode(
        "{\"content\":\"机密排查：检查客户出口防火墙白名单\",\"visibility\":\"internal\"}",
      ),
      headers=json_headers(token="agent-token"),
    )
    assert_eq(n_r.code, 201)

    let (pr_r, pr_b) = @http.post(
      "\{base}/api/tickets/\{ticket_no}/comments",
      @utf8.encode(
        "{\"content\":\"您好，已刷新会话，请重试登录。\",\"visibility\":\"public\"}",
      ),
      headers=json_headers(token="agent-token"),
    )
    assert_eq(pr_r.code, 201)
    let pr_tk = match parse_obj(pr_b.text()).get("ticket") {
      Some(Object(m)) => m
      _ => abort("missing ticket")
    }
    assert_eq(@helpdesk_server.json_str(pr_tk, "status", ""), "in_progress")
    assert_true(@helpdesk_server.json_opt_str(pr_tk, "firstRespondedAt") is Some(_))

    // Guest follow-up MUST NOT see internal note
    let (gr_r, gr_b) = @http.post(
      "\{base}/api/public/track/\{track_token}/reply",
      @utf8.encode("{\"content\":\"已正常登录，谢谢！\"}"),
      headers=json_headers(),
    )
    assert_eq(gr_r.code, 201)
    assert_false(gr_b.text().contains("机密排查"))

    // Agent resolves via PATCH
    let (res_r, _) = @http.request(
      "\{base}/api/tickets/\{ticket_no}",
      @http.Patch,
      json_headers(token="agent-token"),
      "{\"status\":\"resolved\"}",
    )
    assert_eq(res_r.code, 200)

    // Guest submits 5-star CSAT
    let (cs_r, cs_b) = @http.post(
      "\{base}/api/public/track/\{track_token}/csat",
      @utf8.encode("{\"score\":5,\"comment\":\"处理很快！\"}"),
      headers=json_headers(),
    )
    assert_eq(cs_r.code, 200)
    let cs_tk = match parse_obj(cs_b.text()).get("ticket") {
      Some(Object(m)) => m
      _ => abort("missing ticket")
    }
    assert_eq(@helpdesk_server.json_int(cs_tk, "csatScore", 0), 5)
    assert_eq(@helpdesk_server.json_str(cs_tk, "csatComment", ""), "处理很快！")
  })
}

///|
async test "SLA periodic scan deduplication and bot card deep-link formatting" {
  with_test_server(skip_seed=true, agent_user_ids=[10], run=(app, _base, sent) => {
    let tk = app.store.create_ticket(
      "紧急 SLA 扫描测试单",
      "测试预警与超时去重",
      priority="urgent",
      queue_id="q_tech",
      source="internal",
      requester_type="internal",
      requester_id=Some(20),
      requester_name="员工A",
      assignee_id=Some(10),
      assignee_name="坐席小王",
    )
    let created_ms = @plugin_kit.parse_iso_to_ms(tk.created_at).unwrap()

    // 25m elapsed -> 5m left (<= 20% of 30m) -> 1 FR warning
    let (_, w1, b1) = app.run_sla_scan(now_ms=created_ms + 25L * 60_000L)
    assert_eq(w1, 1)
    assert_eq(b1, 0)
    assert_eq(sent.length(), 1)
    assert_true(sent[0].1.contains("**【SLA 告警】"))
    assert_true(sent[0].1.contains("data-app-key=\"home\""))

    // 26m elapsed -> deduplicated (0 new warnings)
    let (_, w2, b2) = app.run_sla_scan(now_ms=created_ms + 26L * 60_000L)
    assert_eq(w2, 0)
    assert_eq(b2, 0)
    assert_eq(sent.length(), 1)

    // 35m elapsed -> 1 FR breach
    let (_, w3, b3) = app.run_sla_scan(now_ms=created_ms + 35L * 60_000L)
    assert_eq(w3, 0)
    assert_eq(b3, 1)
    assert_eq(sent.length(), 2)

    // 36m elapsed -> deduplicated
    let (_, w4, b4) = app.run_sla_scan(now_ms=created_ms + 36L * 60_000L)
    assert_eq(w4, 0)
    assert_eq(b4, 0)
    assert_eq(sent.length(), 2)

    // Card builder never emits empty ticketId
    let empty_card = @helpdesk_server.build_open_ticket_card(None, "打开工单中心")
    assert_false(empty_card.contains("\"ticketId\":\"\""))
    assert_true(empty_card.contains("\"tab\":\"tickets\""))
    let id_card = @helpdesk_server.build_open_ticket_card(Some("tkt_123"), "查看")
    assert_true(id_card.contains("\"ticketId\":\"tkt_123\""))
  })
}

///|
async test "duplicate ticket atomic merge prevents self/double merge and never leaks primary trackToken" {
  with_test_server(skip_seed=true, run=(app, base, _sent) => {
    let primary = app.store.create_ticket(
      "主工单：登录验证码收不到",
      "邮件服务器发信延迟",
      queue_id="q_account",
      source="portal",
      requester_type="external",
      requester_name="客户甲",
      requester_email="a@example.com",
    )
    let dup = app.store.create_ticket(
      "重复工单：忘记密码收不到邮件",
      "点击忘记密码 5 分钟没收到验证码邮件",
      queue_id="q_account",
      source="portal",
      requester_type="external",
      requester_name="客户乙",
      requester_email="b@example.com",
    )
    let third = app.store.create_ticket(
      "第三条工单",
      "禁止合并到已合并工单",
      queue_id="q_account",
      source="internal",
      requester_type="internal",
      requester_id=Some(20),
      requester_name="员工",
    )

    // 1. Self-merge rejected (400)
    let (self_r, _) = @http.post(
      "\{base}/api/tickets/\{dup.id}/merge",
      @utf8.encode("{\"targetTicketId\":\"\{dup.id}\"}"),
      headers=json_headers(token="agent-token"),
    )
    assert_eq(self_r.code, 400)

    // 2. Valid atomic merge (200)
    let (m_r, m_b) = @http.post(
      "\{base}/api/tickets/\{dup.id}/merge",
      @utf8.encode("{\"targetTicketId\":\"\{primary.id}\"}"),
      headers=json_headers(token="agent-token"),
    )
    assert_eq(m_r.code, 200)
    let m_tk = match parse_obj(m_b.text()).get("ticket") {
      Some(Object(o)) => o
      _ => abort("missing ticket")
    }
    assert_eq(@helpdesk_server.json_str(m_tk, "status", ""), "closed")
    assert_eq(@helpdesk_server.json_str(m_tk, "mergedIntoId", ""), primary.id)
    assert_eq(
      @helpdesk_server.json_str(m_tk, "mergedIntoCode", ""),
      primary.ticket_no,
    )

    // 3. Re-merge rejected (400)
    let (dbl_r, _) = @http.post(
      "\{base}/api/tickets/\{dup.id}/merge",
      @utf8.encode("{\"targetTicketId\":\"\{third.id}\"}"),
      headers=json_headers(token="agent-token"),
    )
    assert_eq(dbl_r.code, 400)

    // 4. Merging into already-merged ticket rejected (400)
    let (into_r, _) = @http.post(
      "\{base}/api/tickets/\{third.id}/merge",
      @utf8.encode("{\"targetTicketId\":\"\{dup.id}\"}"),
      headers=json_headers(token="agent-token"),
    )
    assert_eq(into_r.code, 400)

    // 5. Primary has mergedFrom + internal summary note
    let (pd_r, pd_b) = @http.get(
      "\{base}/api/tickets/\{primary.id}",
      headers=bearer_headers("agent-token"),
    )
    assert_eq(pd_r.code, 200)
    let pd_text = pd_b.text()
    assert_true(pd_text.contains(dup.ticket_no))
    assert_true(pd_text.contains("5 分钟没收到验证码邮件"))

    // 6. Public tracker on merged dup ticket shows primary ticketNo, NEVER leaks primary trackToken
    let (pub_r, pub_b) = @http.get("\{base}/api/public/track/\{dup.track_token}")
    assert_eq(pub_r.code, 200)
    let pub_text = pub_b.text()
    assert_true(pub_text.contains(primary.ticket_no))
    assert_false(pub_text.contains(primary.track_token))
  })
}

///|
async test "FAQ knowledge base: portal suggests only published FAQs, tracks helpful & usage counts" {
  with_test_server(skip_seed=true, run=(_app, base, _sent) => {
    // Create unpublished draft FAQ matching "PDF"
    let (dr_r, dr_b) = @http.post(
      "\{base}/api/faqs",
      @utf8.encode(
        "{\"title\":\"内部草稿：PDF 乱码内部调试命令\",\"content\":\"仅供内部研发使用，不得公开\",\"keywords\":\"PDF,乱码,内部\",\"queueId\":\"q_tech\",\"published\":false}",
      ),
      headers=json_headers(token="agent-token"),
    )
    assert_eq(dr_r.code, 201)
    let draft_id = match parse_obj(dr_b.text()).get("faq") {
      Some(Object(o)) => @helpdesk_server.json_str(o, "id", "")
      _ => abort("missing faq")
    }

    // Query < 2 chars returns empty
    let (short_r, short_b) = @http.get("\{base}/api/public/portal/faq-suggest?q=P")
    assert_eq(short_r.code, 200)
    let short_items = match parse_obj(short_b.text()).get("items") {
      Some(Array(a)) => a
      _ => abort("missing items")
    }
    assert_eq(short_items.length(), 0)

    // Query matches seeded published FAQ `faq_pdf_font` and NEVER leaks draft
    let (m_r, m_b) = @http.get(
      "\{base}/api/public/portal/faq-suggest?q=\{@plugin_kit.url_encode("导出 PDF 中文乱码")}&queueId=q_tech",
    )
    assert_eq(m_r.code, 200)
    let m_text = m_b.text()
    assert_true(m_text.contains("faq_pdf_font"))
    assert_false(m_text.contains(draft_id))

    // Helpful count increment on published FAQ
    let (hf_r, hf_b) = @http.post(
      "\{base}/api/public/portal/faq-helpful/faq_pdf_font",
      @utf8.encode(""),
    )
    assert_eq(hf_r.code, 200)
    assert_eq(@helpdesk_server.json_int(parse_obj(hf_b.text()), "helpfulCount", 0), 9)

    // Unpublished FAQ cannot be marked helpful publicly -> 404
    let (dh_r, _) = @http.post(
      "\{base}/api/public/portal/faq-helpful/\{draft_id}",
      @utf8.encode(""),
    )
    assert_eq(dh_r.code, 404)

    // Agent FAQ citation increments usageCount
    let (use_r, use_b) = @http.post(
      "\{base}/api/faqs/faq_pdf_font/use",
      @utf8.encode(""),
      headers=bearer_headers("agent-token"),
    )
    assert_eq(use_r.code, 200)
    let u_faq = match parse_obj(use_b.text()).get("faq") {
      Some(Object(o)) => o
      _ => abort("missing faq")
    }
    assert_eq(@helpdesk_server.json_int(u_faq, "usageCount", 0), 4)
  })
}

///|
async test "upload security: blocks SVG logo, HTML/JS/PHP/EXE & disguised XSS payloads with 400; allows valid PNG" {
  with_test_server(skip_seed=true, run=(_app, base, _sent) => {
    let boundary = "----HelpdeskTestBoundary98765"
    let mp_headers = (tok : String?) => {
      let h : Map[@http.CaseInsensitiveString, String] = Map([])
      h[@http.CaseInsensitiveString("Content-Type")] = "multipart/form-data; boundary=\{boundary}"
      if tok is Some(t) {
        h[@http.CaseInsensitiveString("Authorization")] = "Bearer \{t}"
      }
      h
    }

    // 1. Public portal upload rejects evil.html -> 400
    let html_body = build_multipart_body(
      boundary,
      "file",
      "evil.html",
      "text/html",
      @utf8.encode("<script>alert(1)</script>"),
    )
    let (r_html, _) = @http.post(
      "\{base}/api/public/portal/upload",
      html_body,
      headers=mp_headers(None),
    )
    assert_eq(r_html.code, 400)

    // 2. Public portal upload rejects disguised script in .txt -> 400
    let xss_txt = build_multipart_body(
      boundary,
      "file",
      "notes.txt",
      "text/plain",
      @utf8.encode("hello <script>alert(1)</script>"),
    )
    let (r_xss, _) = @http.post(
      "\{base}/api/public/portal/upload",
      xss_txt,
      headers=mp_headers(None),
    )
    assert_eq(r_xss.code, 400)

    // 3. Internal upload rejects .php and .exe -> 400
    let php_body = build_multipart_body(
      boundary,
      "file",
      "shell.php",
      "application/octet-stream",
      @utf8.encode("<?php system('id'); ?>"),
    )
    let (r_php, _) = @http.post(
      "\{base}/api/uploads",
      php_body,
      headers=mp_headers(Some("agent-token")),
    )
    assert_eq(r_php.code, 400)

    // 4. Portal logo rejects SVG -> 400
    let svg_body = build_multipart_body(
      boundary,
      "file",
      "brand.svg",
      "image/svg+xml",
      @utf8.encode("<svg onload=\"alert(1)\"></svg>"),
    )
    let (r_svg, _) = @http.post(
      "\{base}/api/settings/portal-logo",
      svg_body,
      headers=mp_headers(Some("agent-token")),
    )
    assert_eq(r_svg.code, 400)

    // 5. Portal logo rejects fake PNG (wrong magic bytes) -> 400
    let fake_png = build_multipart_body(
      boundary,
      "file",
      "fake.png",
      "image/png",
      @utf8.encode("not-a-real-png"),
    )
    let (r_fake, _) = @http.post(
      "\{base}/api/settings/portal-logo",
      fake_png,
      headers=mp_headers(Some("agent-token")),
    )
    assert_eq(r_fake.code, 400)

    // 6. Portal logo accepts valid raster PNG -> 201 and serves with nosniff + sandbox CSP
    let good_png = build_multipart_body(
      boundary,
      "file",
      "logo.png",
      "image/png",
      minimal_png_bytes(),
    )
    let (r_ok, b_ok) = @http.post(
      "\{base}/api/settings/portal-logo",
      good_png,
      headers=mp_headers(Some("agent-token")),
    )
    assert_eq(r_ok.code, 201)
    let logo_obj = parse_obj(b_ok.text())
    let logo_url = @helpdesk_server.json_str(logo_obj, "logoUrl", "")
    assert_true(logo_url.has_prefix("/apps/helpdesk/api/uploads/upl_"))
    let file_id = match logo_obj.get("file") {
      Some(Object(f)) => @helpdesk_server.json_str(f, "id", "")
      _ => abort("missing file")
    }

    // Serve uploaded PNG
    let (get_img, img_bytes) = @http.get("\{base}/api/uploads/\{file_id}")
    assert_eq(get_img.code, 200)
    assert_eq(img_bytes.binary().length(), minimal_png_bytes().length())

    // Sign 60s one-time attachment download link -> 1st GET 200, 2nd GET 404
    let (sign_r, sign_b) = @http.post(
      "\{base}/api/downloads/sign",
      @utf8.encode("{\"fileId\":\"\{file_id}\"}"),
      headers=json_headers(),
    )
    assert_eq(sign_r.code, 200)
    let dl_url = @helpdesk_server.json_str(parse_obj(sign_b.text()), "url", "")
    let (dl1, dl1_b) = @http.get("\{base}\{dl_url}")
    assert_eq(dl1.code, 200)
    assert_eq(dl1_b.binary().length(), minimal_png_bytes().length())
    let (dl2, _) = @http.get("\{base}\{dl_url}")
    assert_eq(dl2.code, 404)
  })
}

///|
async test "one-time short link exports (POST /api/exports SheetJS xlsx + CSV compat) return 404 on 2nd GET" {
  with_test_server(run=(_app, base, _sent) => {
    // 1. SheetJS base64 xlsx export
    let payload_bytes = @utf8.encode("PK\u{0003}\u{0004}fake-xlsx-content-for-test")
    let b64 = @plugin_kit.base64_encode(payload_bytes)
    let (exp_r, exp_b) = @http.post(
      "\{base}/api/exports",
      @utf8.encode(
        "{\"filename\":\"helpdesk-report.xlsx\",\"contentBase64\":\"\{b64}\"}",
      ),
      headers=json_headers(token="agent-token"),
    )
    assert_eq(exp_r.code, 200)
    let exp_obj = parse_obj(exp_b.text())
    let dl_url = @helpdesk_server.json_str(exp_obj, "url", "")
    assert_true(dl_url.has_prefix("/apps/helpdesk/api/downloads/"))

    let (g1, g1_b) = @http.get("\{base}\{dl_url}")
    assert_eq(g1.code, 200)
    assert_eq(g1_b.binary(), payload_bytes)
    // 2nd GET MUST return 404 (one-time consume!)
    let (g2, _) = @http.get("\{base}\{dl_url}")
    assert_eq(g2.code, 404)

    // 2. CSV compatibility endpoint
    let today_utc = @plugin_kit.format_date_utc(@plugin_kit.now_ms())
    assert_false(today_utc.has_prefix("1970-"))
    let (csv_r, csv_b) = @http.get(
      "\{base}/api/tickets/export",
      headers=bearer_headers("agent-token"),
    )
    assert_eq(csv_r.code, 200)
    let csv_obj = parse_obj(csv_b.text())
    let csv_filename = @helpdesk_server.json_str(csv_obj, "filename", "")
    assert_false(csv_filename.contains("1970-"))
    assert_eq(csv_filename, "helpdesk-tickets-\{today_utc}.csv")
    let csv_url = @helpdesk_server.json_str(csv_obj, "url", "")
    let (c1, c1_b) = @http.get("\{base}\{csv_url}")
    assert_eq(c1.code, 200)
    assert_true(c1_b.text().contains("HD-1001"))
    let (c2, _) = @http.get("\{base}\{csv_url}")
    assert_eq(c2.code, 404)
  })
}

///|
async test "analytics trend7d uses real UTC dates (never 1970-) and counts today's tickets accurately" {
  with_test_server(run=(_app, base, _sent) => {
    let today_utc = @plugin_kit.format_date_utc(@plugin_kit.now_ms())
    let current_year = today_utc[:4].to_owned()
    assert_false(today_utc.has_prefix("1970-"))

    // Ensure at least one ticket is created on the current UTC day (avoids midnight UTC boundary flakiness with seeded -25m tickets)
    let (cr, _) = @http.post(
      "\{base}/api/public/portal",
      @utf8.encode(
        "{\"title\":\"今日趋势测试工单\",\"description\":\"验证今日工单统计\",\"queueId\":\"q_tech\",\"priority\":\"normal\",\"requesterName\":\"访客\",\"requesterEmail\":\"trend@example.com\"}",
      ),
      headers=json_headers(),
    )
    assert_eq(cr.code, 201)

    let (r, b) = @http.get(
      "\{base}/api/analytics",
      headers=bearer_headers("agent-token"),
    )
    assert_eq(r.code, 200)
    let analytics = match parse_obj(b.text()).get("analytics") {
      Some(Object(m)) => m
      _ => abort("missing analytics")
    }
    let trend = match analytics.get("trend7d") {
      Some(Array(a)) => a
      _ => abort("missing trend7d")
    }
    assert_eq(trend.length(), 7)

    let mut last_date = ""
    let mut today_created : Int32 = 0
    for item in trend {
      match item {
        Object(m) => {
          let d = @helpdesk_server.json_str(m, "date", "")
          assert_false(d.has_prefix("1970-"))
          assert_eq(d.length(), 10)
          if d == today_utc {
            today_created = @helpdesk_server.json_int(m, "created", 0)
          }
          last_date = d
        }
        _ => abort("invalid trend item")
      }
    }
    assert_eq(last_date, today_utc)
    assert_true(last_date.has_prefix(current_year))
    // Seeded HD-1001 and HD-1005 were created within the last hour (today)
    assert_true(today_created >= 1)
  })
}

///|
async test "auto-assignment round-robin & DooTask task linking lifecycle" {
  with_test_server(skip_seed=true, agent_user_ids=[10, 20], run=(app, base, _sent) => {
    // Configure q_tech to round_robin with agents [10, 20]
    let (q_r, _) = @http.request(
      "\{base}/api/queues/q_tech",
      @http.Patch,
      json_headers(token="agent-token"),
      "{\"assignMode\":\"round_robin\",\"agentUserIds\":[10,20]}",
    )
    assert_eq(q_r.code, 200)

    async fn submit_one(idx : Int) -> (String, String) {
      let (r, b) = @http.post(
        "\{base}/api/public/portal",
        @utf8.encode(
          "{\"title\":\"轮询工单 #\{idx}\",\"description\":\"验证自动轮询分派\",\"queueId\":\"q_tech\",\"priority\":\"normal\",\"requesterName\":\"访客\",\"requesterEmail\":\"g@example.com\"}",
        ),
        headers=json_headers(),
      )
      assert_eq(r.code, 201)
      let o = parse_obj(b.text())
      (
        @helpdesk_server.json_str(o, "ticketNo", ""),
        @helpdesk_server.json_str(o, "trackToken", ""),
      )
    }

    let (no1, tok1) = submit_one(1)
    let (no2, _) = submit_one(2)
    let (no3, _) = submit_one(3)

    async fn get_assignee(no : String) -> Int32 {
      let (r, b) = @http.get(
        "\{base}/api/tickets/\{no}",
        headers=bearer_headers("agent-token"),
      )
      assert_eq(r.code, 200)
      match parse_obj(b.text()).get("ticket") {
        Some(Object(t)) => @helpdesk_server.json_int(t, "assigneeId", 0)
        _ => 0
      }
    }
    assert_eq(get_assignee(no1), 10)
    assert_eq(get_assignee(no2), 20)
    assert_eq(get_assignee(no3), 10)

    // Public tracker must NOT expose internal auto-assign system log
    let (p1, p1_b) = @http.get("\{base}/api/public/track/\{tok1}")
    assert_eq(p1.code, 200)
    assert_false(p1_b.text().contains("系统自动分派"))

    // DooTask task linking
    let mut accessible = true
    app.set_task_hooks(
      get_task_one=Some((_, tid) => {
        if tid == 801 && accessible {
          Some({
            id: 801,
            name: "优化组织架构同步批次",
            project_id: Some(10),
            project_name: "核心研发",
            column_name: "测试中",
            completed: true,
            complete_at: Some("2026-12-22T01:00:00.000Z"),
            flow_item_name: "已完成",
            assignees: [],
            updated_at: Some("2026-12-22T01:00:00.000Z"),
          })
        } else {
          None
        }
      }),
    )

    let (l1, l1_b) = @http.post(
      "\{base}/api/tickets/\{no1}/tasks",
      @utf8.encode("{\"taskId\":801}"),
      headers=json_headers(token="agent-token"),
    )
    assert_eq(l1.code, 201)
    assert_false(@helpdesk_server.json_bool(parse_obj(l1_b.text()), "alreadyLinked", true))

    // Idempotent duplicate link -> 200 alreadyLinked=true
    let (l2, l2_b) = @http.post(
      "\{base}/api/tickets/\{no1}/tasks",
      @utf8.encode("{\"taskId\":801}"),
      headers=json_headers(token="agent-token"),
    )
    assert_eq(l2.code, 200)
    assert_true(@helpdesk_server.json_bool(parse_obj(l2_b.text()), "alreadyLinked", false))

    // Graceful fallback when task becomes inaccessible
    accessible = false
    let (tl, tl_b) = @http.get(
      "\{base}/api/tickets/\{no1}/tasks",
      headers=bearer_headers("agent-token"),
    )
    assert_eq(tl.code, 200)
    assert_true(tl_b.text().contains("\"accessible\":false"))
    assert_true(tl_b.text().contains("优化组织架构同步批次"))

    // Unlink task
    let (ul, _) = @http.request(
      "\{base}/api/tickets/\{no1}/tasks/801",
      @http.Delete,
      bearer_headers("agent-token"),
      "",
    )
    assert_eq(ul.code, 200)
  })
}

///|
async test "100% SQLite compatibility with legacy v0.3.1 schema and existing data" {
  let tmp = @fs.tmpdir(prefix="helpdesk_compat_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })
  let db_path = "\{tmp}/helpdesk.db"
  let udir = "\{tmp}/uploads"
  @fs.mkdir(udir, permission=0o755, recursive=true, allow_exist=true)

  // Create a legacy pre-0.4.0 SQLite DB (missing newer columns like assign_mode & merged_into_id)
  let raw_conn = @sqlite3.Connection::open(db_path) catch {
    e => abort("open legacy db failed: \{@debug.to_string(e)}")
  }
  let legacy_sql =
    #|CREATE TABLE queues (
    #|  id TEXT PRIMARY KEY,
    #|  name TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  color TEXT NOT NULL DEFAULT '#84C56A',
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL
    #|);
    #|INSERT INTO queues (id, name, description, color, sort_order, created_at)
    #|  VALUES ('q_legacy', '旧版专线队列', 'legacy queue', '#123456', 1, '2026-01-01T00:00:00.000Z');
    #|CREATE TABLE tickets (
    #|  id TEXT PRIMARY KEY,
    #|  ticket_no TEXT NOT NULL UNIQUE,
    #|  track_token TEXT NOT NULL UNIQUE,
    #|  title TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'open',
    #|  priority TEXT NOT NULL DEFAULT 'normal',
    #|  queue_id TEXT NOT NULL,
    #|  source TEXT NOT NULL DEFAULT 'portal',
    #|  requester_type TEXT NOT NULL DEFAULT 'external',
    #|  requester_id INTEGER,
    #|  requester_name TEXT NOT NULL DEFAULT '',
    #|  requester_email TEXT NOT NULL DEFAULT '',
    #|  requester_avatar TEXT NOT NULL DEFAULT '',
    #|  assignee_id INTEGER,
    #|  assignee_name TEXT NOT NULL DEFAULT '',
    #|  assignee_avatar TEXT NOT NULL DEFAULT '',
    #|  attachments_json TEXT NOT NULL DEFAULT '[]',
    #|  first_response_due_at TEXT NOT NULL,
    #|  first_responded_at TEXT,
    #|  resolution_due_at TEXT NOT NULL,
    #|  resolved_at TEXT,
    #|  closed_at TEXT,
    #|  sla_fr_warned_at TEXT,
    #|  sla_fr_breached_at TEXT,
    #|  sla_res_warned_at TEXT,
    #|  sla_res_breached_at TEXT,
    #|  csat_score INTEGER,
    #|  csat_comment TEXT NOT NULL DEFAULT '',
    #|  csat_submitted_at TEXT,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|INSERT INTO tickets (
    #|  id, ticket_no, track_token, title, description, status, priority, queue_id,
    #|  source, requester_type, requester_name, requester_email,
    #|  first_response_due_at, resolution_due_at, csat_score, csat_comment,
    #|  created_at, updated_at
    #|) VALUES (
    #|  'tkt_legacy_999', 'HD-9999', 'legacy-token-9999', '旧版本保留工单', '原地升级不得丢失',
    #|  'resolved', 'high', 'q_legacy', 'portal', 'external', '老客户', 'old@example.com',
    #|  '2026-01-01T01:00:00.000Z', '2026-01-01T08:00:00.000Z', 5, '非常满意',
    #|  '2026-01-01T00:00:00.000Z', '2026-01-01T02:00:00.000Z'
    #|);
    #|CREATE TABLE sys_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    #|INSERT INTO sys_settings (key, value) VALUES ('portal_settings', '{"enabled":true,"title":"星辰旧版门户","subtitle":"保留品牌","defaultQueueId":"q_legacy","logoUrl":"/apps/helpdesk/api/uploads/upl_0123456789abcdef0123"}');
    #|INSERT INTO sys_settings (key, value) VALUES ('ticket_seq', '9999');
  let mut rem : StringView = legacy_sql[:]
  while true {
    match (raw_conn.prepare_next(rem) catch { _ => None }) {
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
  raw_conn.close() catch { _ => () }

  // Now open the exact same DB with v0.4.0 Store (with skip_seed=false to prove seed does NOT clobber existing data!)
  let store = @helpdesk_server.Store::open(db_path, skip_seed=false)
  defer store.close()

  // Existing queue preserved and migrated with assign_mode='manual'
  let q = store.get_queue_by_id("q_legacy").unwrap()
  assert_eq(q.name, "旧版专线队列")
  assert_eq(q.assign_mode, "manual")

  // Existing ticket preserved and NOT clobbered by demo seed
  let tk = store.get_ticket_by_id("HD-9999").unwrap()
  assert_eq(tk.title, "旧版本保留工单")
  assert_eq(tk.queue_name, "旧版专线队列")
  assert_eq(tk.csat_score, Some(5))
  assert_eq(tk.merged_into_id, None)
  assert_eq(store.get_ticket_by_id("HD-1001"), None)

  // Existing portal branding preserved
  let ps = store.get_portal_settings()
  assert_eq(ps.title, "星辰旧版门户")
  assert_eq(ps.logo_url, "/apps/helpdesk/api/uploads/upl_0123456789abcdef0123")

  // Next ticket number continues from 9999 -> HD-10000
  let next_tk = store.create_ticket(
    "升级后新建工单",
    "验证编号连续性",
    queue_id="q_legacy",
  )
  assert_eq(next_tk.ticket_no, "HD-10000")
}

///|
fn assert_valid_search_entry_contract(entry : Json) -> Unit raise {
  match entry {
    Object(m) => {
      assert_true(@helpdesk_server.json_str(m, "id", "") != "")
      assert_true(@helpdesk_server.json_str(m, "title", "") != "")
      assert_true(m.get("desc") is Some(String(_)))
      assert_true(m.get("activity") is Some(String(_)))
      assert_true(m.get("icon") is Some(String(_)))
      match m.get("tags") {
        Some(Array(tags)) => {
          assert_true(tags.length() <= 3)
          for t in tags {
            match t {
              Object(tm) => {
                assert_true(@helpdesk_server.json_str(tm, "name", "") != "")
                let tone = @helpdesk_server.json_str(tm, "tone", "")
                assert_true(
                  tone == "success" ||
                  tone == "danger" ||
                  tone == "warning" ||
                  tone == "info" ||
                  tone == "muted",
                )
              }
              _ => fail("tag must be object")
            }
          }
        }
        _ => fail("tags must be array")
      }
      match m.get("open") {
        Some(Object(om)) => {
          assert_eq(@helpdesk_server.json_str(om, "key", ""), "home")
          match om.get("query") {
            Some(Object(qm)) =>
              for _, v in qm {
                match v {
                  String(_) | Number(_) | True | False => ()
                  _ => fail("open.query values must be flat primitives")
                }
              }
            _ => fail("open.query must be object")
          }
        }
        _ => fail("open must be object")
      }
    }
    _ => fail("entry must be object")
  }
}

///|
async test "GET /api/unified-search: auth, visibility, entities, pagination, i18n, contract" {
  with_test_server(skip_seed=true, run=(app, base, _sent) => {
    // 1. Unauthenticated -> 401
    let (unauth_res, _) = @http.get("\{base}/api/unified-search?term=VPN")
    assert_eq(unauth_res.code, 401)

    // Seed controlled tickets and FAQs with unique token FEDSRCH77
    let tk_member = app.store.create_ticket(
      "FEDSRCH77 网关异常排查",
      "成员自己的 FEDSRCH77 报障单",
      requester_id=Some(20),
      requester_name="普通员工小李",
      requester_email="member@local",
      priority="urgent",
    )
    let tk_other = app.store.create_ticket(
      "FEDSRCH77 机密内部工单",
      "仅坐席可见的其他人工单",
      requester_id=Some(99),
      requester_name="外部客户",
      requester_email="ext@example.com",
      priority="high",
    )
    let faq_pub = app.store.create_faq(
      "FEDSRCH77 单点登录配置指南",
      "配置回调地址并同步元数据",
      keywords="fedsrch77,oauth",
      published=true,
    )
    let _ = app.store.create_faq(
      "FEDSRCH77 内部排错草稿",
      "坐席内部参考文档",
      keywords="fedsrch77",
      published=false,
    )

    // 2. Empty term -> empty entries, isPaginated=false, cursor=null
    let (empty_res, empty_body) = @http.get(
      "\{base}/api/unified-search?term=",
      headers=bearer_headers("agent-token"),
    )
    assert_eq(empty_res.code, 200)
    let empty_obj = parse_obj(empty_body.text())
    match empty_obj.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => fail("expected entries array")
    }
    assert_eq(empty_obj.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(empty_obj.get("cursor"), Some(Json::null()))

    // 3. Agent searches "FEDSRCH77" -> sees both tickets AND both FAQs (4 total)
    let (ag_res, ag_body) = @http.get(
      "\{base}/api/unified-search?term=FEDSRCH77&limit=10",
      headers=bearer_headers("agent-token"),
    )
    assert_eq(ag_res.code, 200)
    let ag_obj = parse_obj(ag_body.text())
    let ag_entries = match ag_obj.get("entries") {
      Some(Array(arr)) => arr
      _ => fail("expected entries")
    }
    assert_eq(ag_entries.length(), 4)
    for e in ag_entries {
      assert_valid_search_entry_contract(e)
    }
    assert_eq(ag_obj.get("isPaginated"), Some(Json::boolean(false)))

    // Verify both ticket & FAQ ids present
    let ag_ids : Array[String] = []
    for e in ag_entries {
      if e is Object(m) {
        ag_ids.push(@helpdesk_server.json_str(m, "id", ""))
      }
    }
    assert_true(ag_ids.contains(tk_member.id))
    assert_true(ag_ids.contains(tk_other.id))
    assert_true(ag_ids.contains("faq:\{faq_pub.id}"))

    // 4. Regular member searches "FEDSRCH77" -> ONLY sees own ticket (never tk_other, never FAQs!)
    let (mem_res, mem_body) = @http.get(
      "\{base}/api/unified-search?q=FEDSRCH77&limit=10",
      headers=bearer_headers("member-token"),
    )
    assert_eq(mem_res.code, 200)
    let mem_obj = parse_obj(mem_body.text())
    let mem_entries = match mem_obj.get("entries") {
      Some(Array(arr)) => arr
      _ => fail("expected entries")
    }
    assert_eq(mem_entries.length(), 1)
    assert_valid_search_entry_contract(mem_entries[0])
    if mem_entries[0] is Object(m) {
      assert_eq(@helpdesk_server.json_str(m, "id", ""), tk_member.id)
    }

    // 5. Pagination: limit=2, cursor=0 -> 2 entries, isPaginated=true, cursor="2"; cursor=2 -> 2 entries, isPaginated=false
    let en_hdrs = bearer_headers("agent-token")
    en_hdrs[@http.CaseInsensitiveString("Accept-Language")] = "en-US"
    let (p1_res, p1_body) = @http.get(
      "\{base}/api/unified-search?term=FEDSRCH77&limit=2&cursor=0",
      headers=en_hdrs,
    )
    assert_eq(p1_res.code, 200)
    let p1_obj = parse_obj(p1_body.text())
    match p1_obj.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 2)
      _ => fail("expected 2 entries on page 1")
    }
    assert_eq(p1_obj.get("isPaginated"), Some(Json::boolean(true)))
    assert_eq(@helpdesk_server.json_str(p1_obj, "cursor", ""), "2")
    // Verify English tag label present
    assert_true(p1_body.text().contains("Open"))

    let (p2_res, p2_body) = @http.get(
      "\{base}/api/unified-search?term=FEDSRCH77&limit=2&cursor=2",
      headers=en_hdrs,
    )
    assert_eq(p2_res.code, 200)
    let p2_obj = parse_obj(p2_body.text())
    match p2_obj.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 2)
      _ => fail("expected 2 entries on page 2")
    }
    assert_eq(p2_obj.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(p2_obj.get("cursor"), Some(Json::null()))
  })
}
