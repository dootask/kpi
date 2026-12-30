///|
/// Comprehensive unit & HTTP integration tests for DooTask Quotes & Statements backend.

///|
async fn with_test_server(
  skip_seed~ : Bool = true,
  f : async (@quotes_server.AppState, String) -> Unit,
) -> Unit {
  let suffix = @plugin_kit.random_hex(6)
  let base_dir = "/tmp/dootask-quotes-test-\{suffix}"
  let static_dir = "\{base_dir}/public"
  @fs.mkdir(
    "\{static_dir}/assets",
    permission=0o755,
    recursive=true,
    allow_exist=true,
  )
  @fs.write_file(
    "\{static_dir}/index.html",
    b"<!doctype html><html><body>QUOTES_SPA</body></html>",
  )
  @fs.write_file(
    "\{static_dir}/assets/app.js",
    b"console.log('quotes-plain');",
  )
  @fs.write_file(
    "\{static_dir}/assets/app.js.br",
    b"BR_PRECOMPRESSED_QUOTES",
  )
  @fs.write_file(
    "\{static_dir}/assets/app.js.gz",
    b"GZ_PRECOMPRESSED_QUOTES",
  )

  let config : @quotes_server.AppConfig = {
    db_path: "\{base_dir}/quotes.db",
    static_dir,
    dootask_server: "http://127.0.0.1:9",
    app_id: "quotes",
    app_secret: "",
    admin_user_ids: [1],
    default_company_name: "测试星辰云科有限公司",
    skip_seed,
    version: "0.1.0-test",
    dev_bypass_auth: false,
  }

  let app = @quotes_server.AppState::init(config)
  app.set_auth_hook(
    Some(fn(tok) {
      match tok {
        "admin-tok" =>
          Some({
            userid: 1,
            nickname: "商务管理员",
            email: "admin@test.local",
            avatar: "",
            is_admin: true,
            token: tok,
          })
        "sales-tok" =>
          Some({
            userid: 10,
            nickname: "张销售",
            email: "sales@test.local",
            avatar: "",
            is_admin: false,
            token: tok,
          })
        "other-tok" =>
          Some({
            userid: 20,
            nickname: "李同事",
            email: "other@test.local",
            avatar: "",
            is_admin: false,
            token: tok,
          })
        _ => None
      }
    }),
  )

  let addr = @socket.Addr::parse("127.0.0.1:0")
  let srv = @http.Server(addr, reuse_addr=true)
  let bound = srv.addr
  let base_url = "http://127.0.0.1:\{bound.port()}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))
    defer {
      srv.close()
      app.close()
    }
    f(app, base_url)
  })
}

///|
fn auth_headers(tok : String) -> Map[@http.CaseInsensitiveString, String] {
  let h : Map[@http.CaseInsensitiveString, String] = Map([])
  h["Authorization"] = "Bearer \{tok}"
  h
}

///|
async fn http_delete_req(
  base_url : String,
  path : String,
  headers : Map[@http.CaseInsensitiveString, String],
) -> (@http.Response, String) {
  let client = @http.Client(base_url)
  defer client.close()
  client.request(@http.Delete, path, extra_headers=headers)
  let res = client.end_request()
  let text = client.read_all().text()
  (res, text)
}

///|
fn parse_json_obj(body : &@io.Data) -> Map[String, Json] raise {
  let raw = body.text()
  let parsed = @json.parse(raw)
  match parsed {
    Object(m) => m
    _ => fail("expected JSON object, got: \{raw}")
  }
}

///|
fn parse_json_str_obj(raw : String) -> Map[String, Json] raise {
  let parsed = @json.parse(raw)
  match parsed {
    Object(m) => m
    _ => fail("expected JSON object, got: \{raw}")
  }
}

///|
test "domain multi-line discounts, VAT separation & gross margin accuracy" {
  let items : Array[@quotes_server.QuoteItemInput] = [
    {
      catalog_item_id: "c1",
      code: "SKU-1",
      name: "企业软件许可",
      spec: "",
      unit: "套",
      quantity: 2.0,
      unit_price: 10000.0,
      cost_price: 3000.0,
      discount_percent: 10.0,
      tax_rate: 6.0,
    },
    {
      catalog_item_id: "c2",
      code: "SKU-2",
      name: "硬件一体机",
      spec: "",
      unit: "台",
      quantity: 1.0,
      unit_price: 20000.0,
      cost_price: 12000.0,
      discount_percent: 0.0,
      tax_rate: 13.0,
    },
  ]
  let calc = @quotes_server.calculate_quote_totals(items, "percent", 10.0)
  assert_eq(calc.subtotal_excl_tax, 34200.0)
  assert_eq(calc.discount_total, 5800.0)
  assert_eq(calc.tax_total, 3312.0)
  assert_eq(calc.grand_total, 37512.0)
  assert_eq(calc.cost_total, 18000.0)
  assert_eq(calc.gross_profit, 16200.0)
  assert_eq(calc.gross_margin, 47.37)
}

///|
async test "401 auth guard, seed idempotency, and static .br/.gz + Vary serving" {
  with_test_server(skip_seed=false, (_app, base) => {
    // 1. Health check public
    let (h_res, h_body) = @http.get("\{base}/api/health")
    assert_eq(h_res.code, 200)
    let hm = parse_json_obj(h_body)
    assert_eq(@quotes_server.json_bool(hm, "ok", false), true)

    // 2. Missing or invalid Bearer token -> 401
    let (u_res, _) = @http.get("\{base}/api/quotes")
    assert_eq(u_res.code, 401)
    let (u2_res, _) = @http.get(
      "\{base}/api/catalog",
      headers=auth_headers("bad-token"),
    )
    assert_eq(u2_res.code, 401)

    // 3. Seeded data: 6 catalog items + 4 latest quotes (3 quotes + 1 statement)
    let (c_res, c_body) = @http.get(
      "\{base}/api/catalog",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(c_res.code, 200)
    let cm = parse_json_obj(c_body)
    guard cm.get("items") is Some(Array(cat_arr)) else {
      fail("missing catalog items")
    }
    assert_eq(cat_arr.length(), 6)

    let (q_res, q_body) = @http.get(
      "\{base}/api/quotes",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(q_res.code, 200)
    let qm = parse_json_obj(q_body)
    guard qm.get("items") is Some(Array(qt_arr)) else {
      fail("missing quote items")
    }
    assert_eq(qt_arr.length(), 4)

    // 4. Static .br/.gz precompressed serving + Vary: Accept-Encoding + missing asset 404
    let br_h : Map[@http.CaseInsensitiveString, String] = Map([])
    br_h["Accept-Encoding"] = "gzip, deflate, br"
    let (br_res, br_body) = @http.get(
      "\{base}/apps/quotes/assets/app.js",
      headers=br_h,
    )
    assert_eq(br_res.code, 200)
    assert_eq(br_res.headers.get("content-encoding"), Some("br"))
    assert_eq(br_res.headers.get("vary"), Some("Accept-Encoding"))
    assert_eq(br_body.text(), "BR_PRECOMPRESSED_QUOTES")

    let gz_h : Map[@http.CaseInsensitiveString, String] = Map([])
    gz_h["Accept-Encoding"] = "gzip"
    let (gz_res, gz_body) = @http.get(
      "\{base}/apps/quotes/assets/app.js",
      headers=gz_h,
    )
    assert_eq(gz_res.code, 200)
    assert_eq(gz_res.headers.get("content-encoding"), Some("gzip"))
    assert_eq(gz_body.text(), "GZ_PRECOMPRESSED_QUOTES")

    let (miss_res, _) = @http.get("\{base}/apps/quotes/assets/missing.js")
    assert_eq(miss_res.code, 404)

    // SPA fallback for public quote link /apps/quotes/q/some-token
    let (spa_res, spa_body) = @http.get("\{base}/apps/quotes/q/demo-token")
    assert_eq(spa_res.code, 200)
    assert_true(spa_body.text().contains("QUOTES_SPA"))
  })
}

///|
async test "full lifecycle: public cost redaction, SHA-256 confirm lock 409, revision v2, expiry interception & 60s export link" {
  with_test_server(skip_seed=true, (app, base) => {
    let notified : Array[(Int32, String)] = []
    app.set_notify_hook(
      Some(fn(uid, msg) {
        notified.push((uid, msg))
        true
      }),
    )

    // 1. Sales user creates a quote draft with internal cost & notes
    let create_payload =
      #|{
      #|  "docType": "quote",
      #|  "title": "星河科技私有化报价方案",
      #|  "customerName": "星河科技有限公司",
      #|  "customerContact": "陈总",
      #|  "currency": "CNY",
      #|  "discountType": "percent",
      #|  "discountValue": 5,
      #|  "validUntil": "2099-12-31",
      #|  "internalNotes": "绝密底价8折，不可外泄",
      #|  "items": [
      #|    {
      #|      "code": "SKU-001",
      #|      "name": "私有化平台许可",
      #|      "unit": "套",
      #|      "quantity": 2,
      #|      "unitPrice": 20000,
      #|      "costPrice": 5000,
      #|      "discountPercent": 0,
      #|      "taxRate": 6
      #|    }
      #|  ]
      #|}
    let (cr_res, cr_body) = @http.post(
      "\{base}/api/quotes",
      create_payload,
      headers=auth_headers("sales-tok"),
    )
    assert_eq(cr_res.code, 201)
    let cr_obj = parse_json_obj(cr_body)
    guard cr_obj.get("quote") is Some(Object(q1)) else {
      fail("missing quote")
    }
    let q1_id = @quotes_server.json_str(q1, "id", "")
    assert_true(q1_id != "")
    assert_eq(@quotes_server.json_double(q1, "costTotal", 0.0), 10000.0)
    assert_true(@quotes_server.json_double(q1, "grossMargin", 0.0) > 70.0)

    // Other non-admin colleague cannot view sales's quote (403)
    let (forb_res, _) = @http.get(
      "\{base}/api/quotes/\{q1_id}",
      headers=auth_headers("other-tok"),
    )
    assert_eq(forb_res.code, 403)

    // 2. Send quote with passcode "8866"
    let (send_res, send_body) = @http.post(
      "\{base}/api/quotes/\{q1_id}/send",
      "{\"sharePasscode\":\"8866\"}",
      headers=auth_headers("sales-tok"),
    )
    assert_eq(send_res.code, 200)
    let send_obj = parse_json_obj(send_body)
    guard send_obj.get("quote") is Some(Object(sq)) else {
      fail("missing sent quote")
    }
    let share_token = @quotes_server.json_str(sq, "shareToken", "")
    assert_true(share_token.length() >= 16)

    // 3. Public view without passcode -> passcode gate, no line items leaked
    let (gate_res, gate_body) = @http.get(
      "\{base}/api/public/quotes/\{share_token}",
    )
    assert_eq(gate_res.code, 200)
    let gate_obj = parse_json_obj(gate_body)
    assert_eq(@quotes_server.json_bool(gate_obj, "requiresPasscode", false), true)
    assert_true(gate_obj.get("quote") is None)

    // 4. Public view WITH correct passcode -> strictly hides internal cost, margin & internalNotes!
    let (pub_res, pub_body) = @http.get(
      "\{base}/api/public/quotes/\{share_token}?passcode=8866",
    )
    assert_eq(pub_res.code, 200)
    let pub_text = pub_body.text()
    assert_false(pub_text.contains("costPrice"))
    assert_false(pub_text.contains("costTotal"))
    assert_false(pub_text.contains("grossProfit"))
    assert_false(pub_text.contains("grossMargin"))
    assert_false(pub_text.contains("lineCost"))
    assert_false(pub_text.contains("internalNotes"))
    assert_false(pub_text.contains("绝密底价"))

    // Verify viewCount incremented to 1
    let (chk_res, chk_body) = @http.get(
      "\{base}/api/quotes/\{q1_id}",
      headers=auth_headers("sales-tok"),
    )
    assert_eq(chk_res.code, 200)
    let chk_obj = parse_json_obj(chk_body)
    guard chk_obj.get("quote") is Some(Object(cq)) else {
      fail("missing detail")
    }
    assert_eq(@quotes_server.json_int(cq, "viewCount", 0), 1)

    // 5. Customer confirms online with handwritten signature -> SHA-256 digest locked & notifies sales owner!
    let confirm_payload =
      #|{
      #|  "passcode": "8866",
      #|  "confirmedByName": "陈思远",
      #|  "confirmedByContact": "chen@xinghe.example",
      #|  "confirmedRemark": "确认无误，请安排合同",
      #|  "signatureMode": "handwritten",
      #|  "signatureData": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
      #|}
    let (cf_res, cf_body) = @http.post(
      "\{base}/api/public/quotes/\{share_token}/confirm",
      confirm_payload,
    )
    assert_eq(cf_res.code, 200)
    let cf_obj = parse_json_obj(cf_body)
    let sha = @quotes_server.json_str(cf_obj, "contentSha256", "")
    assert_eq(sha.length(), 64)
    assert_true(notified.length() >= 1)
    assert_eq(notified[0].0, 10)
    assert_true(notified[0].1.contains("陈思远"))

    // 6. Confirmed quote tamper-lock protection: PUT, void, DELETE must return HTTP 409 QUOTE_LOCKED!
    let (put_res, put_body) = @http.put(
      "\{base}/api/quotes/\{q1_id}",
      create_payload,
      headers=auth_headers("sales-tok"),
    )
    assert_eq(put_res.code, 409)
    let put_err = parse_json_obj(put_body)
    assert_eq(@quotes_server.json_str(put_err, "code", ""), "QUOTE_LOCKED")

    let (void_res, void_body) = @http.post(
      "\{base}/api/quotes/\{q1_id}/void",
      "{\"reason\":\"try void\"}",
      headers=auth_headers("sales-tok"),
    )
    assert_eq(void_res.code, 409)
    let void_err = parse_json_obj(void_body)
    assert_eq(@quotes_server.json_str(void_err, "code", ""), "QUOTE_LOCKED")

    let (del_res, del_text) = http_delete_req(
      base,
      "/api/quotes/\{q1_id}",
      auth_headers("sales-tok"),
    )
    assert_eq(del_res.code, 409)
    let del_err = parse_json_str_obj(del_text)
    assert_eq(@quotes_server.json_str(del_err, "code", ""), "QUOTE_LOCKED")

    // 7. Create Revision v2 from locked v1 -> succeeds with version=2, status=draft, keeps v1 in revisions!
    let (rev_res, rev_body) = @http.post(
      "\{base}/api/quotes/\{q1_id}/revise",
      "{}",
      headers=auth_headers("sales-tok"),
    )
    assert_eq(rev_res.code, 201)
    let rev_obj = parse_json_obj(rev_body)
    guard rev_obj.get("quote") is Some(Object(q2)) else {
      fail("missing revised quote")
    }
    assert_eq(@quotes_server.json_int(q2, "version", 0), 2)
    assert_eq(@quotes_server.json_str(q2, "status", ""), "draft")
    guard q2.get("revisions") is Some(Array(revs)) else {
      fail("missing revisions")
    }
    assert_eq(revs.length(), 2)

    // 8. Expiry interception: quote with validUntil in the past cannot be confirmed (HTTP 410 QUOTE_EXPIRED)
    let exp_payload =
      #|{
      #|  "docType": "quote",
      #|  "title": "已过期测试报价单",
      #|  "customerName": "过期测试客户",
      #|  "validUntil": "2020-01-01",
      #|  "sendNow": true,
      #|  "items": [{"code":"E1","name":"测试项","unit":"项","quantity":1,"unitPrice":1000,"costPrice":200,"taxRate":6}]
      #|}
    let (ex_cr, ex_body) = @http.post(
      "\{base}/api/quotes",
      exp_payload,
      headers=auth_headers("sales-tok"),
    )
    assert_eq(ex_cr.code, 201)
    let ex_obj = parse_json_obj(ex_body)
    guard ex_obj.get("quote") is Some(Object(exq)) else {
      fail("missing expired quote")
    }
    let ex_token = @quotes_server.json_str(exq, "shareToken", "")
    let (ex_cf, ex_cf_body) = @http.post(
      "\{base}/api/public/quotes/\{ex_token}/confirm",
      "{\"confirmedByName\":\"迟到客户\"}",
    )
    assert_eq(ex_cf.code, 410)
    let ex_err = parse_json_obj(ex_cf_body)
    assert_eq(@quotes_server.json_str(ex_err, "code", ""), "QUOTE_EXPIRED")

    // 9. 60s one-time export download link -> 1st GET 200, 2nd GET 404
    let (exp_res, exp_body) = @http.post(
      "\{base}/api/exports",
      "{\"filename\":\"quotes.xlsx\",\"contentBase64\":\"UEsDBAoAAAAA\"}",
      headers=auth_headers("sales-tok"),
    )
    assert_eq(exp_res.code, 200)
    let exp_m = parse_json_obj(exp_body)
    let dl_url = @quotes_server.json_str(exp_m, "url", "")
    assert_true(dl_url.has_prefix("/apps/quotes/api/downloads/"))
    let (dl1, _) = @http.get("\{base}\{dl_url}")
    assert_eq(dl1.code, 200)
    let (dl2, _) = @http.get("\{base}\{dl_url}")
    assert_eq(dl2.code, 404)

    // 10. Customer revision request feedback loop + Catalog CRUD & bulk import
    let (s2_res, s2_body) = @http.post(
      "\{base}/api/quotes/\{@quotes_server.json_str(q2, "id", "")}/send",
      "{}",
      headers=auth_headers("sales-tok"),
    )
    assert_eq(s2_res.code, 200)
    let s2_obj = parse_json_obj(s2_body)
    guard s2_obj.get("quote") is Some(Object(q2s)) else {
      fail("missing q2 sent")
    }
    let q2_tok = @quotes_server.json_str(q2s, "shareToken", "")
    let (rr_res, rr_body) = @http.post(
      "\{base}/api/public/quotes/\{q2_tok}/request-revision",
      "{\"requesterName\":\"陈思远\",\"comment\":\"希望追加 1 年运维服务\"}",
    )
    assert_eq(rr_res.code, 200)
    let rr_obj = parse_json_obj(rr_body)
    guard rr_obj.get("quote") is Some(Object(q2r)) else {
      fail("missing revised feedback quote")
    }
    assert_eq(@quotes_server.json_str(q2r, "status", ""), "revision_requested")
    assert_eq(
      @quotes_server.json_str(q2r, "revisionComment", ""),
      "希望追加 1 年运维服务",
    )

    let (imp_res, imp_body) = @http.post(
      "\{base}/api/catalog/import",
      "{\"items\":[{\"code\":\"SKU-IMP-99\",\"name\":\"导入测试服务\",\"unit\":\"次\",\"unitPrice\":5000,\"costPrice\":1500,\"taxRate\":6}]}",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(imp_res.code, 200)
    let imp_obj = parse_json_obj(imp_body)
    assert_eq(@quotes_server.json_int(imp_obj, "imported", 0), 1)
  })
}

///|
async test "unified-search: auth, quotes + catalog hits, permission isolation, pagination, i18n" {
  with_test_server(skip_seed=false, (_app, base) => {
    // 1. Missing token -> 401
    let (unauth, _) = @http.get("\{base}/api/unified-search?term=QT")
    assert_eq(unauth.code, 401)

    // 2. Empty term -> empty entries, isPaginated=false
    let (empty_r, empty_b) = @http.get(
      "\{base}/api/unified-search?term=",
      headers=auth_headers("admin-tok"),
    )
    assert_eq(empty_r.code, 200)
    let empty_obj = parse_json_obj(empty_b)
    assert_eq(@quotes_server.json_bool(empty_obj, "isPaginated", true), false)
    guard empty_obj.get("entries") is Some(Array(empty_arr)) else {
      fail("missing entries")
    }
    assert_eq(empty_arr.length(), 0)

    // 3. Sales creates a private quote (owner=10, no CC)
    let create_body =
      #|{
      #|  "docType": "quote",
      #|  "title": "星河量子专用报价方案",
      #|  "customerName": "星河量子科技",
      #|  "currency": "CNY",
      #|  "internalNotes": "绝密内部成本备忘SECRET_COST_NOTE",
      #|  "items": [
      #|    {"code": "SKU-Q-9", "name": "量子加速网关", "unit": "套", "quantity": 1, "unitPrice": 50000, "costPrice": 12000, "discountPercent": 0, "taxRate": 6}
      #|  ]
      #|}
    let (cr, cb) = @http.post(
      "\{base}/api/quotes",
      create_body,
      headers=auth_headers("sales-tok"),
    )
    assert_eq(cr.code, 201)
    let cr_obj = parse_json_obj(cb)
    guard cr_obj.get("quote") is Some(Object(qobj)) else {
      fail("missing created quote")
    }
    let qid = @quotes_server.json_str(qobj, "id", "")

    // 4. Sales (owner) & Admin can find the private quote
    for tok in ["sales-tok", "admin-tok"] {
      let (sr, sb) = @http.get(
        "\{base}/api/unified-search?term=%E6%98%9F%E6%B2%B3%E9%87%8F%E5%AD%90",
        headers=auth_headers(tok),
      )
      assert_eq(sr.code, 200)
      let sobj = parse_json_obj(sb)
      guard sobj.get("entries") is Some(Array(entries)) else {
        fail("missing entries")
      }
      assert_eq(entries.length(), 1)
      guard entries[0] is Object(e0) else { fail("entry not object") }
      assert_eq(@quotes_server.json_str(e0, "id", ""), qid)
      assert_eq(
        @quotes_server.json_str(e0, "title", ""),
        "星河量子专用报价方案",
      )
      // Must NOT leak internalNotes
      assert_false(
        @quotes_server.json_str(e0, "desc", "").contains("SECRET_COST_NOTE"),
      )
      guard e0.get("open") is Some(Object(open)) else { fail("missing open") }
      assert_eq(@quotes_server.json_str(open, "key", ""), "home")
      guard open.get("query") is Some(Object(oq)) else {
        fail("missing open.query")
      }
      assert_eq(@quotes_server.json_str(oq, "quote_id", ""), qid)
    }

    // 5. Unrelated member (other-tok, userid=20) MUST NOT see sales's private quote
    let (oth_r, oth_b) = @http.get(
      "\{base}/api/unified-search?term=%E6%98%9F%E6%B2%B3%E9%87%8F%E5%AD%90",
      headers=auth_headers("other-tok"),
    )
    assert_eq(oth_r.code, 200)
    let oth_obj = parse_json_obj(oth_b)
    guard oth_obj.get("entries") is Some(Array(oth_entries)) else {
      fail("missing entries")
    }
    assert_eq(oth_entries.length(), 0)

    // 6. Catalog SKU hit via fallback `q` parameter
    let (cat_r, cat_b) = @http.get(
      "\{base}/api/unified-search?q=SKU-SLA-005",
      headers=auth_headers("other-tok"),
    )
    assert_eq(cat_r.code, 200)
    let cat_obj = parse_json_obj(cat_b)
    guard cat_obj.get("entries") is Some(Array(cat_entries)) else {
      fail("missing entries")
    }
    assert_true(cat_entries.length() >= 1)

    // 7. Pagination & Accept-Language: en
    let en_h = auth_headers("admin-tok")
    en_h["Accept-Language"] = "en-US"
    let (p1_r, p1_b) = @http.get(
      "\{base}/api/unified-search?term=SKU-&limit=2&cursor=0",
      headers=en_h,
    )
    assert_eq(p1_r.code, 200)
    let p1 = parse_json_obj(p1_b)
    assert_eq(@quotes_server.json_bool(p1, "isPaginated", false), true)
    assert_eq(@quotes_server.json_str(p1, "cursor", ""), "2")
    guard p1.get("entries") is Some(Array(p1_arr)) else {
      fail("missing p1 entries")
    }
    assert_eq(p1_arr.length(), 2)
    guard p1_arr[0] is Object(pe0) else { fail("not obj") }
    guard pe0.get("tags") is Some(Array(ptags)) else { fail("missing tags") }
    assert_true(ptags.length() >= 1 && ptags.length() <= 3)
    guard ptags[0] is Object(pt0) else { fail("tag not obj") }
    let tname = @quotes_server.json_str(pt0, "name", "")
    assert_true(tname == "Quote" || tname == "Statement" || tname == "Catalog")
  })
}
