///|
/// Comprehensive unit & HTTP integration tests for DooTask Inventory & Warehouse backend.

///|
async fn with_test_server(
  skip_seed~ : Bool = true,
  f : async (AppState, String) -> Unit,
) -> Unit {
  let suffix = @plugin_kit.random_hex(6)
  let base_dir = "/tmp/dootask-inventory-test-\{suffix}"
  let static_dir = "\{base_dir}/public"
  @fs.mkdir(
    "\{static_dir}/assets",
    permission=0o755,
    recursive=true,
    allow_exist=true,
  )
  @fs.write_file(
    "\{static_dir}/index.html",
    b"<!doctype html><html><body>INVENTORY_SPA</body></html>",
  )
  @fs.write_file(
    "\{static_dir}/assets/app.js",
    b"console.log('inventory-plain');",
  )
  @fs.write_file(
    "\{static_dir}/assets/app.js.br",
    b"BR_PRECOMPRESSED_BYTES",
  )
  @fs.write_file(
    "\{static_dir}/assets/app.js.gz",
    b"GZ_PRECOMPRESSED_BYTES",
  )

  let config : AppConfig = {
    db_path: "\{base_dir}/inventory.db",
    static_dir,
    dootask_server: "http://127.0.0.1:9",
    app_id: "inventory",
    app_secret: "",
    admin_user_ids: [1],
    default_alert_dialog_id: 9001,
    skip_seed,
    version: "0.1.0-test",
    dev_bypass_auth: false,
  }

  let app = AppState::init(config)
  app.set_auth_hook(
    Some(fn(tok) {
      match tok {
        "admin-tok" =>
          Some({
            userid: 1,
            nickname: "仓库管理员",
            email: "admin@test.local",
            avatar: "",
            is_admin: true,
            token: tok,
          })
        "staff-tok" =>
          Some({
            userid: 10,
            nickname: "采购员小李",
            email: "staff@test.local",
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
fn parse_json_obj(body : &@io.Data) -> Map[String, Json] raise {
  let txt = body.text()
  match @json.parse(txt) {
    Object(m) => m
    _ => fail("Expected JSON object, got: \{txt}")
  }
}

///|
fn obj_get_str(m : Map[String, Json], key : String) -> String {
  json_str(m, key, "")
}

///|
test "domain: moving weighted average cost, sale profit, low stock, XSS & formula guard" {
  // First inbound: 0 -> +10 @ 100 => avg = 100
  assert_eq(calc_moving_avg_cost(0.0, 0.0, 10.0, 100.0), 100.0)
  // Second inbound: 10 @ 100 + 10 @ 120 => avg = 110
  assert_eq(calc_moving_avg_cost(10.0, 100.0, 10.0, 120.0), 110.0)
  // Third inbound: 20 @ 110 + 5 @ 135 => (2200 + 675) / 25 = 115
  assert_eq(calc_moving_avg_cost(20.0, 110.0, 5.0, 135.0), 115.0)

  // Sale profit calculation
  let (amt, cost, prof) = calc_sale_line(4.0, 160.0, 115.0)
  assert_eq(amt, 640.0)
  assert_eq(cost, 460.0)
  assert_eq(prof, 180.0)
  assert_eq(calc_profit_margin(prof, amt), 28.13)

  // Low stock check
  assert_true(is_low_stock(4.0, 10.0, true))
  assert_false(is_low_stock(10.0, 10.0, true))
  assert_false(is_low_stock(0.0, 0.0, true))

  // XSS detection
  assert_true(contains_xss("<script>alert(1)</script>"))
  assert_true(contains_xss("<img src=x onerror=alert(1)>"))
  assert_true(contains_xss("javascript:alert(1)"))
  assert_false(contains_xss("27寸 4K IPS 显示器"))

  // Formula neutralization
  let cleaned = sanitize_import_cell("name", "=CMD|' /C calc'!A0")
  assert_false(cleaned.has_prefix("="))
  assert_eq(sanitize_import_cell("code", "+SKU-001"), "SKU-001")

  // Real millisecond date formatting (never 1970)
  let today = today_iso_date()
  assert_false(today.has_prefix("1970"))
  assert_eq(today.length(), 10)
}

///|
async test "http: 401 auth enforcement, health check, and pre-compressed .br/.gz static hosting" {
  with_test_server(skip_seed=true, (_app, base_url) => {
    // 1. Public /api/health returns 200
    let (h_res, h_body) = @http.get("\{base_url}/api/health")
    assert_eq(h_res.code, 200)
    let h_obj = parse_json_obj(h_body)
    assert_eq(obj_get_str(h_obj, "app"), "inventory")

    // 2. Protected endpoints without Bearer token -> 401
    let (u1, _) = @http.get("\{base_url}/api/skus")
    assert_eq(u1.code, 401)
    let (u2, _) = @http.get("\{base_url}/api/dashboard")
    assert_eq(u2.code, 401)

    // 3. Invalid Bearer token -> 401
    let (u3, _) = @http.get(
      "\{base_url}/api/me",
      headers=auth_headers("invalid-token"),
    )
    assert_eq(u3.code, 401)

    // 4. Static .br negotiation
    let br_h : Map[@http.CaseInsensitiveString, String] = Map([])
    br_h["Accept-Encoding"] = "gzip, deflate, br"
    let (br_res, br_body) = @http.get(
      "\{base_url}/apps/inventory/assets/app.js",
      headers=br_h,
    )
    assert_eq(br_res.code, 200)
    assert_eq(br_res.headers.get("content-encoding"), Some("br"))
    assert_eq(br_res.headers.get("vary"), Some("Accept-Encoding"))
    assert_eq(br_body.text(), "BR_PRECOMPRESSED_BYTES")

    // 5. Static .gz negotiation
    let gz_h : Map[@http.CaseInsensitiveString, String] = Map([])
    gz_h["Accept-Encoding"] = "gzip"
    let (gz_res, gz_body) = @http.get(
      "\{base_url}/assets/app.js",
      headers=gz_h,
    )
    assert_eq(gz_res.code, 200)
    assert_eq(gz_res.headers.get("content-encoding"), Some("gzip"))
    assert_eq(gz_body.text(), "GZ_PRECOMPRESSED_BYTES")

    // 6. Missing /assets/* -> 404, SPA route -> index.html
    let (miss_res, _) = @http.get("\{base_url}/assets/nonexistent.js")
    assert_eq(miss_res.code, 404)
    let (spa_res, spa_body) = @http.get("\{base_url}/orders/detail")
    assert_eq(spa_res.code, 200)
    assert_true(spa_body.text().contains("INVENTORY_SPA"))
  })
}

///|
async test "http: SKU unique lock, moving average cost, 409 INSUFFICIENT_STOCK, transfer atomicity, and stocktake balancing" {
  with_test_server(skip_seed=true, (_app, base_url) => {
    let hdr = auth_headers("admin-tok")

    // Create 2 warehouses
    let (w1_res, w1_body) = @http.post(
      "\{base_url}/api/warehouses",
      Json::object(
        Map([
          ("code", Json::string("WH-A")),
          ("name", Json::string("总部主仓")),
          ("location", Json::string("上海")),
        ]),
      ).stringify(),
      headers=hdr,
    )
    assert_eq(w1_res.code, 201)
    let wh1_id = match parse_json_obj(w1_body).get("item") {
      Some(Object(m)) => obj_get_str(m, "id")
      _ => fail("missing warehouse 1")
    }

    let (w2_res, w2_body) = @http.post(
      "\{base_url}/api/warehouses",
      Json::object(
        Map([
          ("code", Json::string("WH-B")),
          ("name", Json::string("华东分仓")),
          ("location", Json::string("苏州")),
        ]),
      ).stringify(),
      headers=hdr,
    )
    assert_eq(w2_res.code, 201)
    let wh2_id = match parse_json_obj(w2_body).get("item") {
      Some(Object(m)) => obj_get_str(m, "id")
      _ => fail("missing warehouse 2")
    }

    // Create SKU
    let sku_payload = Json::object(
      Map([
        ("skuCode", Json::string("sku-test-01")),
        ("name", Json::string("高精度温湿度传感器")),
        ("spec", Json::string("工业 RS485")),
        ("category", Json::string("工业备件")),
        ("unit", Json::string("个")),
        ("minStock", Json::number(10.0)),
        ("maxStock", Json::number(100.0)),
        ("refPurchasePrice", Json::number(100.0)),
        ("refSalePrice", Json::number(180.0)),
      ]),
    ).stringify()
    let (s1_res, s1_body) = @http.post(
      "\{base_url}/api/skus",
      sku_payload,
      headers=hdr,
    )
    assert_eq(s1_res.code, 201)
    let sku_id = match parse_json_obj(s1_body).get("item") {
      Some(Object(m)) => {
        assert_eq(obj_get_str(m, "skuCode"), "SKU-TEST-01")
        obj_get_str(m, "id")
      }
      _ => fail("missing sku")
    }

    // SKU Unique Lock (case-insensitive) -> HTTP 409 SKU_DUPLICATE
    let (dup_res, dup_body) = @http.post(
      "\{base_url}/api/skus",
      sku_payload,
      headers=hdr,
    )
    assert_eq(dup_res.code, 409)
    assert_eq(obj_get_str(parse_json_obj(dup_body), "code"), "SKU_DUPLICATE")

    // Purchase Inbound #1: 10 units @ 100.0 => avg_cost = 100.0
    let (po1_res, _) = @http.post(
      "\{base_url}/api/orders",
      Json::object(
        Map([
          ("orderType", Json::string("purchase_in")),
          ("warehouseId", Json::string(wh1_id)),
          (
            "items",
            Json::array([
              Json::object(
                Map([
                  ("skuId", Json::string(sku_id)),
                  ("quantity", Json::number(10.0)),
                  ("unitPrice", Json::number(100.0)),
                ]),
              ),
            ]),
          ),
        ]),
      ).stringify(),
      headers=hdr,
    )
    assert_eq(po1_res.code, 201)

    // Purchase Inbound #2: 10 units @ 120.0 => avg_cost = (10*100 + 10*120)/20 = 110.0
    let (po2_res, _) = @http.post(
      "\{base_url}/api/orders",
      Json::object(
        Map([
          ("orderType", Json::string("purchase_in")),
          ("warehouseId", Json::string(wh1_id)),
          (
            "items",
            Json::array([
              Json::object(
                Map([
                  ("skuId", Json::string(sku_id)),
                  ("quantity", Json::number(10.0)),
                  ("unitPrice", Json::number(120.0)),
                ]),
              ),
            ]),
          ),
        ]),
      ).stringify(),
      headers=hdr,
    )
    assert_eq(po2_res.code, 201)

    let (_, sku_after_po) = @http.get(
      "\{base_url}/api/skus/\{sku_id}",
      headers=hdr,
    )
    match parse_json_obj(sku_after_po).get("item") {
      Some(Object(m)) => {
        assert_eq(json_double(m, "totalStock", 0.0), 20.0)
        assert_eq(json_double(m, "avgCost", 0.0), 110.0)
      }
      _ => fail("expected sku item")
    }

    // Sale Outbound exceeding stock (25 > 20) -> HTTP 409 INSUFFICIENT_STOCK
    let (over_res, over_body) = @http.post(
      "\{base_url}/api/orders",
      Json::object(
        Map([
          ("orderType", Json::string("sale_out")),
          ("warehouseId", Json::string(wh1_id)),
          (
            "items",
            Json::array([
              Json::object(
                Map([
                  ("skuId", Json::string(sku_id)),
                  ("quantity", Json::number(25.0)),
                  ("unitPrice", Json::number(180.0)),
                ]),
              ),
            ]),
          ),
        ]),
      ).stringify(),
      headers=hdr,
    )
    assert_eq(over_res.code, 409)
    assert_eq(
      obj_get_str(parse_json_obj(over_body), "code"),
      "INSUFFICIENT_STOCK",
    )

    // Sale Outbound with two lines of the same SKU whose sum (12+12=24) exceeds 20 -> HTTP 409 INSUFFICIENT_STOCK
    let (dup_line_res, dup_line_body) = @http.post(
      "\{base_url}/api/orders",
      Json::object(
        Map([
          ("orderType", Json::string("sale_out")),
          ("warehouseId", Json::string(wh1_id)),
          (
            "items",
            Json::array([
              Json::object(
                Map([
                  ("skuId", Json::string(sku_id)),
                  ("quantity", Json::number(12.0)),
                  ("unitPrice", Json::number(180.0)),
                ]),
              ),
              Json::object(
                Map([
                  ("skuId", Json::string(sku_id)),
                  ("quantity", Json::number(12.0)),
                  ("unitPrice", Json::number(180.0)),
                ]),
              ),
            ]),
          ),
        ]),
      ).stringify(),
      headers=hdr,
    )
    assert_eq(dup_line_res.code, 409)
    assert_eq(
      obj_get_str(parse_json_obj(dup_line_body), "code"),
      "INSUFFICIENT_STOCK",
    )

    // Valid Sale Outbound: 5 units @ 180.0 (cost 110.0) => revenue 900, cost 550, profit 350, remaining 15
    let (so_res, so_body) = @http.post(
      "\{base_url}/api/orders",
      Json::object(
        Map([
          ("orderType", Json::string("sale_out")),
          ("warehouseId", Json::string(wh1_id)),
          (
            "items",
            Json::array([
              Json::object(
                Map([
                  ("skuId", Json::string(sku_id)),
                  ("quantity", Json::number(5.0)),
                  ("unitPrice", Json::number(180.0)),
                ]),
              ),
            ]),
          ),
        ]),
      ).stringify(),
      headers=hdr,
    )
    assert_eq(so_res.code, 201)
    match parse_json_obj(so_body).get("item") {
      Some(Object(m)) => {
        assert_eq(json_double(m, "totalAmount", 0.0), 900.0)
        assert_eq(json_double(m, "totalCost", 0.0), 550.0)
        assert_eq(json_double(m, "totalProfit", 0.0), 350.0)
      }
      _ => fail("expected sale order")
    }

    // Cross-Warehouse Transfer: 6 units WH-A -> WH-B (WH-A: 15 -> 9, WH-B: 0 -> 6, total stays 15)
    let (tr_res, _) = @http.post(
      "\{base_url}/api/orders",
      Json::object(
        Map([
          ("orderType", Json::string("transfer")),
          ("warehouseId", Json::string(wh1_id)),
          ("targetWarehouseId", Json::string(wh2_id)),
          (
            "items",
            Json::array([
              Json::object(
                Map([
                  ("skuId", Json::string(sku_id)),
                  ("quantity", Json::number(6.0)),
                ]),
              ),
            ]),
          ),
        ]),
      ).stringify(),
      headers=hdr,
    )
    assert_eq(tr_res.code, 201)

    // Transfer exceeding source warehouse (12 > 9) -> HTTP 409 INSUFFICIENT_STOCK
    let (tr_fail_res, _) = @http.post(
      "\{base_url}/api/orders",
      Json::object(
        Map([
          ("orderType", Json::string("transfer")),
          ("warehouseId", Json::string(wh1_id)),
          ("targetWarehouseId", Json::string(wh2_id)),
          (
            "items",
            Json::array([
              Json::object(
                Map([
                  ("skuId", Json::string(sku_id)),
                  ("quantity", Json::number(12.0)),
                ]),
              ),
            ]),
          ),
        ]),
      ).stringify(),
      headers=hdr,
    )
    assert_eq(tr_fail_res.code, 409)

    // Stocktake in WH-A: system=9, actual=3 -> diff=-6 (stocktake_loss), total becomes 3+6=9 < minStock(10) -> LOW STOCK!
    let (st_res, st_body) = @http.post(
      "\{base_url}/api/orders",
      Json::object(
        Map([
          ("orderType", Json::string("stocktake")),
          ("warehouseId", Json::string(wh1_id)),
          (
            "items",
            Json::array([
              Json::object(
                Map([
                  ("skuId", Json::string(sku_id)),
                  ("actualQty", Json::number(3.0)),
                ]),
              ),
            ]),
          ),
        ]),
      ).stringify(),
      headers=hdr,
    )
    assert_eq(st_res.code, 201)
    let st_obj = parse_json_obj(st_body)
    assert_eq(json_int(st_obj, "lowStockCount", 0), 1)

    // Verify SKU is now low stock (9 < 10) and ledger contains all movements
    let (_, final_sku_body) = @http.get(
      "\{base_url}/api/skus/\{sku_id}",
      headers=hdr,
    )
    let final_obj = parse_json_obj(final_sku_body)
    match final_obj.get("item") {
      Some(Object(m)) => {
        assert_eq(json_double(m, "totalStock", 0.0), 9.0)
        assert_true(json_bool(m, "isLowStock", false))
      }
      _ => fail("missing final sku")
    }
    match final_obj.get("ledger") {
      Some(Array(rows)) => {
        // 2 purchase_in + 1 sale_out + 2 transfer(out+in) + 1 stocktake_loss = 6 ledger rows
        assert_eq(rows.length(), 6)
      }
      _ => fail("missing ledger array")
    }
  })
}

///|
async test "http: XSS rejection, batch import formula guard, low-stock alert & badge, 60s one-time export short link" {
  with_test_server(skip_seed=false, (app, base_url) => {
    let hdr = auth_headers("admin-tok")
    let sent_alerts : Array[(Int32, String)] = []
    let badge_updates : Array[(Int32, Int32)] = []
    app.set_notify_hook(
      Some(fn(did, md) {
        sent_alerts.push((did, md))
        true
      }),
    )
    app.set_badge_hook(
      Some(fn(uid, cnt) { badge_updates.push((uid, cnt)) }),
    )

    // 1. Verify idempotent seed data: 3 warehouses, 8 SKUs (2 low-stock), 10 orders, real dates in trend
    let (dash_res, dash_body) = @http.get(
      "\{base_url}/api/dashboard?days=7",
      headers=hdr,
    )
    assert_eq(dash_res.code, 200)
    let dash = parse_json_obj(dash_body)
    assert_eq(json_int(dash, "totalSkuCount", 0), 8)
    assert_eq(json_int(dash, "lowStockCount", 0), 2)
    assert_eq(json_int(dash, "totalOrdersCount", 0), 10)
    assert_true(json_double(dash, "totalStockValue", 0.0) > 0.0)
    assert_true(json_double(dash, "periodGrossProfit", 0.0) > 0.0)
    match dash.get("trend") {
      Some(Array(pts)) => {
        assert_eq(pts.length(), 7)
        for p in pts {
          if p is Object(pm) {
            let d = obj_get_str(pm, "date")
            assert_false(d.has_prefix("1970"))
            assert_eq(d.length(), 10)
          }
        }
      }
      _ => fail("missing trend array")
    }

    // 2. XSS rejection on SKU creation -> HTTP 400 XSS_REJECTED
    let (xss_res, xss_body) = @http.post(
      "\{base_url}/api/skus",
      Json::object(
        Map([
          ("skuCode", Json::string("SKU-XSS-1")),
          ("name", Json::string("<script>alert('xss')</script>")),
        ]),
      ).stringify(),
      headers=hdr,
    )
    assert_eq(xss_res.code, 400)
    assert_eq(obj_get_str(parse_json_obj(xss_body), "code"), "XSS_REJECTED")

    // 3. Batch import: sanitizes formula injection and skips XSS rows
    let (imp_res, imp_body) = @http.post(
      "\{base_url}/api/skus/import",
      Json::object(
        Map([
          (
            "rows",
            Json::array([
              Json::object(
                Map([
                  ("skuCode", Json::string("=SKU-IMP-01")),
                  ("name", Json::string("+安全导轨电源")),
                  ("category", Json::string("工业备件")),
                  ("unit", Json::string("台")),
                  ("minStock", Json::number(5.0)),
                  ("refPurchasePrice", Json::number(88.0)),
                  ("refSalePrice", Json::number(140.0)),
                ]),
              ),
              Json::object(
                Map([
                  ("skuCode", Json::string("SKU-IMP-BAD")),
                  ("name", Json::string("<svg onload=alert(1)>")),
                ]),
              ),
            ]),
          ),
        ]),
      ).stringify(),
      headers=hdr,
    )
    assert_eq(imp_res.code, 200)
    let imp_obj = parse_json_obj(imp_body)
    assert_eq(json_int(imp_obj, "imported", 0), 1)
    assert_eq(json_int(imp_obj, "skipped", 0), 1)

    // 4. Low-stock alert trigger -> dispatches to group 9001 & updates badge
    let (al_res, al_body) = @http.post(
      "\{base_url}/api/alerts/low-stock",
      "{}",
      headers=hdr,
    )
    assert_eq(al_res.code, 200)
    let al_obj = parse_json_obj(al_body)
    match al_obj.get("log") {
      Some(Object(lm)) => {
        assert_eq(json_int(lm, "dialogId", 0), 9001)
        assert_true(json_bool(lm, "sentOk", false))
      }
      _ => fail("missing alert log")
    }
    assert_eq(sent_alerts.length(), 1)
    assert_eq(sent_alerts[0].0, 9001)
    assert_true(sent_alerts[0].1.contains("SKU-KB-MECH"))
    assert_true(badge_updates.length() > 0)

    // 5. 60s one-time export short link (1st GET -> 200, 2nd GET -> 404)
    let b64 = @plugin_kit.base64_encode(b"EXCEL_BINARY_PAYLOAD")
    let (exp_res, exp_body) = @http.post(
      "\{base_url}/api/exports",
      Json::object(
        Map([
          ("filename", Json::string("inventory-ledger.xlsx")),
          ("contentBase64", Json::string(b64)),
        ]),
      ).stringify(),
      headers=hdr,
    )
    assert_eq(exp_res.code, 200)
    let dl_url = obj_get_str(parse_json_obj(exp_body), "url")
    assert_true(dl_url.has_prefix("/apps/inventory/api/downloads/"))

    let (dl1_res, dl1_body) = @http.get("\{base_url}\{dl_url}")
    assert_eq(dl1_res.code, 200)
    assert_eq(dl1_body.text(), "EXCEL_BINARY_PAYLOAD")

    let (dl2_res, _) = @http.get("\{base_url}\{dl_url}")
    assert_eq(dl2_res.code, 404)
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
fn assert_valid_search_entry(entry : Json) -> Unit raise {
  guard entry is Object(m) else { fail("entry must be JSON object") }
  assert_true(obj_get_str(m, "id") != "")
  assert_true(obj_get_str(m, "title") != "")
  assert_eq(obj_get_str(m, "icon"), "")
  match m.get("tags") {
    Some(Array(tags)) => {
      assert_true(tags.length() <= 3)
      for t in tags {
        guard t is Object(tm) else { fail("tag must be object") }
        assert_true(obj_get_str(tm, "name") != "")
        assert_true(is_valid_search_tone(obj_get_str(tm, "tone")))
      }
    }
    _ => fail("tags must be array")
  }
  match m.get("open") {
    Some(Object(om)) => {
      assert_eq(obj_get_str(om, "key"), "home")
      match om.get("query") {
        Some(Object(qm)) =>
          for _, v in qm {
            match v {
              String(_) | Number(_, ..) | True | False => ()
              _ => fail("open.query values must be flat primitives")
            }
          }
        _ => fail("open.query must be object")
      }
    }
    _ => fail("open must be object")
  }
}

///|
async test "http: unified-search auth, empty term, SKU/order/warehouse/partner hits, soft-delete isolation, cursor pagination, and i18n" {
  with_test_server(skip_seed=false, (_app, base_url) => {
    let admin_hdr = auth_headers("admin-tok")
    let staff_hdr = auth_headers("staff-tok")

    // 1. Auth enforcement: missing & invalid token -> 401
    let (unauth_res, _) = @http.get("\{base_url}/api/unified-search?term=SKU")
    assert_eq(unauth_res.code, 401)
    let (bad_res, _) = @http.get(
      "\{base_url}/api/unified-search?term=SKU",
      headers=auth_headers("bad-tok"),
    )
    assert_eq(bad_res.code, 401)

    // 2. Empty term returns {entries: [], isPaginated: false, cursor: null}
    let (empty_res, empty_body) = @http.get(
      "\{base_url}/api/unified-search?term=%20%20",
      headers=staff_hdr,
    )
    assert_eq(empty_res.code, 200)
    let empty_obj = parse_json_obj(empty_body)
    match empty_obj.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => fail("expected empty entries array")
    }
    assert_false(json_bool(empty_obj, "isPaginated", true))
    assert_eq(empty_obj.get("cursor"), Some(Json::null()))

    // 3. SKU hit via `term` + `q` fallback + open.query validation
    let (sku_res, sku_body) = @http.get(
      "\{base_url}/api/unified-search?q=SKU-NB-14&limit=10",
      headers=staff_hdr,
    )
    assert_eq(sku_res.code, 200)
    let sku_obj = parse_json_obj(sku_body)
    match sku_obj.get("entries") {
      Some(Array(arr)) => {
        assert_true(arr.length() >= 2) // SKU + orders containing SKU-NB-14
        let mut saw_sku = false
        let mut saw_order = false
        for e in arr {
          assert_valid_search_entry(e)
          if e is Object(em) {
            let eid = obj_get_str(em, "id")
            if eid == "sku:sku_nb14" {
              saw_sku = true
              match em.get("open") {
                Some(Object(om)) =>
                  match om.get("query") {
                    Some(Object(qm)) => {
                      assert_eq(obj_get_str(qm, "tab"), "skus")
                      assert_eq(obj_get_str(qm, "skuId"), "sku_nb14")
                    }
                    _ => fail("missing open.query")
                  }
                _ => fail("missing open")
              }
            } else if eid.has_prefix("order:") {
              saw_order = true
            }
          }
        }
        assert_true(saw_sku)
        assert_true(saw_order)
      }
      _ => fail("expected entries array")
    }

    // 4. Direct Order hit by order_no -> open.query.tab=orders & orderId
    let (ord_res, ord_body) = @http.get(
      "\{base_url}/api/unified-search?term=PO-202612-0001",
      headers=staff_hdr,
    )
    assert_eq(ord_res.code, 200)
    match parse_json_obj(ord_body).get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 1)
        assert_valid_search_entry(arr[0])
        if arr[0] is Object(em) {
          assert_eq(obj_get_str(em, "id"), "order:ord_seed_01")
          match em.get("open") {
            Some(Object(om)) =>
              match om.get("query") {
                Some(Object(qm)) => {
                  assert_eq(obj_get_str(qm, "tab"), "orders")
                  assert_eq(obj_get_str(qm, "orderId"), "ord_seed_01")
                }
                _ => fail("missing order open.query")
              }
            _ => fail("missing order open")
          }
        }
      }
      _ => fail("expected order entries")
    }

    // 5. Warehouse & Partner hits + Accept-Language: en bilingual tags
    let en_hdr : Map[@http.CaseInsensitiveString, String] = Map([])
    en_hdr["Authorization"] = "Bearer staff-tok"
    en_hdr["Accept-Language"] = "en-US,en;q=0.9"
    let (wh_res, wh_body) = @http.get(
      "\{base_url}/api/unified-search?term=WH-HQ",
      headers=en_hdr,
    )
    assert_eq(wh_res.code, 200)
    match parse_json_obj(wh_body).get("entries") {
      Some(Array(arr)) => {
        assert_true(arr.length() >= 1)
        let mut saw_wh = false
        for e in arr {
          assert_valid_search_entry(e)
          if e is Object(em) && obj_get_str(em, "id") == "warehouse:wh_hq" {
            saw_wh = true
            match em.get("tags") {
              Some(Array(tags)) =>
                if tags[0] is Object(tm) {
                  assert_eq(obj_get_str(tm, "name"), "Warehouse")
                }
              _ => fail("missing tags")
            }
          }
        }
        assert_true(saw_wh)
      }
      _ => fail("expected warehouse entries")
    }

    let (ptn_res, ptn_body) = @http.get(
      "\{base_url}/api/unified-search?term=SUP-001",
      headers=en_hdr,
    )
    assert_eq(ptn_res.code, 200)
    match parse_json_obj(ptn_body).get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 1)
        assert_valid_search_entry(arr[0])
        if arr[0] is Object(em) {
          assert_eq(obj_get_str(em, "id"), "partner:sup_001")
          match em.get("tags") {
            Some(Array(tags)) =>
              if tags[0] is Object(tm) {
                assert_eq(obj_get_str(tm, "name"), "Supplier")
              }
            _ => fail("missing partner tags")
          }
        }
      }
      _ => fail("expected partner entry")
    }

    // 6. Soft-deleted SKU visibility isolation: inactive SKU must not be returned
    let (create_res, create_body) = @http.post(
      "\{base_url}/api/skus",
      Json::object(
        Map([
          ("skuCode", Json::string("SKU-DEL-ISOLATE")),
          ("name", Json::string("待下架测试货品")),
          ("category", Json::string("测试分类")),
          ("unit", Json::string("件")),
        ]),
      ).stringify(),
      headers=admin_hdr,
    )
    assert_eq(create_res.code, 201)
    let del_sku_id = match parse_json_obj(create_body).get("item") {
      Some(Object(m)) => obj_get_str(m, "id")
      _ => fail("missing created sku")
    }
    let (before_del_res, before_del_body) = @http.get(
      "\{base_url}/api/unified-search?term=SKU-DEL-ISOLATE",
      headers=staff_hdr,
    )
    assert_eq(before_del_res.code, 200)
    match parse_json_obj(before_del_body).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 1)
      _ => fail("expected 1 hit before delete")
    }
    // Non-admin cannot delete -> 403
    let (forbid_res, _) = @http.request(
      "\{base_url}/api/skus/\{del_sku_id}",
      @http.Delete,
      staff_hdr,
      "",
    )
    assert_eq(forbid_res.code, 403)
    // Admin soft-deletes SKU (is_active = 0) -> excluded from unified-search
    let (del_res, _) = @http.request(
      "\{base_url}/api/skus/\{del_sku_id}",
      @http.Delete,
      admin_hdr,
      "",
    )
    assert_eq(del_res.code, 200)
    let (after_del_res, after_del_body) = @http.get(
      "\{base_url}/api/unified-search?term=SKU-DEL-ISOLATE",
      headers=admin_hdr,
    )
    assert_eq(after_del_res.code, 200)
    match parse_json_obj(after_del_body).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => fail("expected 0 hits after soft delete")
    }

    // 7. Pagination cursor & limit clamping (term=2026 matches 8 SKU barcodes + 10 order numbers = 18)
    let seen_ids : Array[String] = []
    let mut cursor_str = "0"
    let mut pages = 0
    while true {
      pages += 1
      assert_true(pages <= 10)
      let (p_res, p_body) = @http.get(
        "\{base_url}/api/unified-search?term=2026&limit=4&cursor=\{cursor_str}",
        headers=staff_hdr,
      )
      assert_eq(p_res.code, 200)
      let p = parse_json_obj(p_body)
      match p.get("entries") {
        Some(Array(arr)) => {
          assert_true(arr.length() >= 1 && arr.length() <= 4)
          for e in arr {
            assert_valid_search_entry(e)
            if e is Object(em) {
              let id = obj_get_str(em, "id")
              assert_false(seen_ids.contains(id))
              seen_ids.push(id)
            }
          }
        }
        _ => fail("expected entries array on page \{pages}")
      }
      if json_bool(p, "isPaginated", false) {
        let next_c = obj_get_str(p, "cursor")
        assert_true(next_c != "")
        cursor_str = next_c
      } else {
        assert_eq(p.get("cursor"), Some(Json::null()))
        break
      }
    }
    assert_eq(seen_ids.length(), 18)
    assert_eq(pages, 5)

    // limit=0 clamps to 1
    let (clamp_res, clamp_body) = @http.get(
      "\{base_url}/api/unified-search?term=2026&limit=0",
      headers=staff_hdr,
    )
    assert_eq(clamp_res.code, 200)
    let clamp_obj = parse_json_obj(clamp_body)
    match clamp_obj.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 1)
      _ => fail("expected clamped 1 entry")
    }
    assert_true(json_bool(clamp_obj, "isPaginated", false))
    assert_eq(obj_get_str(clamp_obj, "cursor"), "1")
  })
}
