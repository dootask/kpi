///|
fn json_get_obj(j : Json, key : String) -> Map[String, Json] {
  match j {
    Object(m) =>
      match m.get(key) {
        Some(Object(inner)) => inner
        _ => abort("expected object at key: " + key)
      }
    _ => abort("expected JSON object")
  }
}

///|
fn json_get_arr(j : Json, key : String) -> Array[Json] {
  match j {
    Object(m) =>
      match m.get(key) {
        Some(Array(arr)) => arr
        _ => abort("expected array at key: " + key)
      }
    _ => abort("expected JSON object")
  }
}

///|
fn json_get_str(m : Map[String, Json], key : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    _ => abort("expected string at key: " + key)
  }
}

///|
fn json_get_num(m : Map[String, Json], key : String) -> Double {
  match m.get(key) {
    Some(Number(n, ..)) => n
    _ => abort("expected number at key: " + key)
  }
}

///|
fn json_get_bool(m : Map[String, Json], key : String) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    _ => abort("expected bool at key: " + key)
  }
}

///|
fn bearer_headers(token : String) -> Map[@http.CaseInsensitiveString, String] {
  let h : Map[@http.CaseInsensitiveString, String] = Map([])
  h[@http.CaseInsensitiveString("Authorization")] = "Bearer \{token}"
  h
}

///|
fn json_bearer_headers(
  token : String,
) -> Map[@http.CaseInsensitiveString, String] {
  let h = bearer_headers(token)
  h[@http.CaseInsensitiveString("Content-Type")] = "application/json"
  h
}

///|
fn make_formula_cfg(
  expr : String,
  format : String,
  precision~ : Int = 2,
  currency? : String,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["expression"] = Json::string(expr)
  obj["format"] = Json::string(format)
  obj["precision"] = Json::number(precision.to_double())
  if currency is Some(c) {
    obj["currency"] = Json::string(c)
  }
  Json::object(obj)
}

///|
test "base64 decode, url decode, admin id parsing, and path safety" {
  // Base64 standard & padded
  let b1 = @tables_server.decode_base64("SGVsbG8sIE1vb25CaXQh").unwrap()
  assert_eq(@utf8.decode(b1), "Hello, MoonBit!")
  let b2 = @tables_server.decode_base64("YQ==").unwrap()
  assert_eq(@utf8.decode(b2), "a")
  let b3 = @tables_server.decode_base64("YWI=").unwrap()
  assert_eq(@utf8.decode(b3), "ab")
  assert_true(@tables_server.decode_base64("%%%invalid%%%") is None)

  // URL decode + split_path_query
  let (path, q) = @tables_server.split_path_query(
    "/api/tables/tbl_1/events?token=abc%20123&k=v",
  )
  assert_eq(path, "/api/tables/tbl_1/events")
  assert_eq(q.get("token"), Some("abc 123"))
  assert_eq(q.get("k"), Some("v"))

  // Admin IDs
  assert_eq(@tables_server.parse_admin_ids("1, 42, bad, 99"), [1, 42, 99])
  assert_eq(@tables_server.parse_admin_ids(""), [])

  // Path traversal protection
  assert_true(@tables_server.is_safe_relative_path("/assets/index.js"))
  assert_true(@tables_server.is_safe_relative_path("/workbook/wb_123"))
  assert_false(@tables_server.is_safe_relative_path("/../etc/passwd"))
  assert_false(@tables_server.is_safe_relative_path("/assets/%2e%2e/secret"))
  assert_false(@tables_server.is_safe_relative_path("/foo\\bar"))
}

///|
test "accepts_encoding parsing respects case and ;q=0" {
  assert_true(@tables_server.accepts_encoding("gzip, deflate, br", "br"))
  assert_true(@tables_server.accepts_encoding("gzip, deflate, br", "gzip"))
  assert_true(@tables_server.accepts_encoding("BR, GZIP", "br"))
  assert_true(@tables_server.accepts_encoding("br;q=1.0, gzip;q=0.5", "br"))
  assert_true(@tables_server.accepts_encoding("br;q=0, gzip;q=0.8", "gzip"))
  assert_false(@tables_server.accepts_encoding("br;q=0, gzip;q=0.8", "br"))
  assert_false(@tables_server.accepts_encoding("br;q=0.000", "br"))
  assert_false(@tables_server.accepts_encoding("gzip, deflate", "br"))
  assert_false(@tables_server.accepts_encoding("", "br"))
  assert_false(@tables_server.accepts_encoding("gzip, br", ""))
}

///|
async test "sqlite WAL migrations, auto-seeding, and skip_seed flag" {
  let tmp = @fs.tmpdir(prefix="tables_seed_")
  defer @fs.rmdir(tmp, recursive=true, allow_missing=true)

  // 1. Auto-seed enabled (default)
  let db1 = "\{tmp}/seeded.db"
  let store1 = @tables_server.Store::open(db1)
  defer store1.close()
  assert_eq(store1.journal_mode().to_lower(), "wal")
  @tables_server.seed_initial_workbooks(store1, false)
  let wbs = store1.list_workbooks()
  assert_eq(wbs.length(), 2)
  assert_eq(wbs[0].name, "采购与供应链台账")
  assert_eq(wbs[1].name, "轻量进销存管理")
  assert_eq(wbs[0].tables.length(), 1)
  assert_eq(wbs[0].tables[0].name, "采购申请明细")
  assert_eq(wbs[0].tables[0].record_count, 6)
  assert_eq(wbs[1].tables[0].name, "库存明细")
  assert_eq(wbs[1].tables[0].record_count, 6)

  // Idempotent re-seed does not duplicate workbooks
  @tables_server.seed_initial_workbooks(store1, false)
  assert_eq(store1.count_workbooks(), 2)

  // Verify live formula values on seeded procurement table
  let proc_tid = wbs[0].tables[0].id
  let proc_fields = store1.list_fields(proc_tid)
  let proc_records = store1.list_records(proc_tid, proc_fields)
  let mut total_fid = ""
  let mut status_fid = ""
  for f in proc_fields {
    if f.name == "含税总价" {
      total_fid = f.id
    } else if f.name == "预算状态" {
      status_fid = f.id
    }
  }
  assert_true(total_fid != "")
  assert_true(status_fid != "")
  // Row 0: 14999 * 4 * (1 - 0.05) * 1.13 = 64405.71
  let r0_total = match proc_records[0].computed.get(total_fid) {
    Some(Object(m)) => m
    _ => abort("missing computed total")
  }
  assert_eq(json_get_bool(r0_total, "ok"), true)
  assert_eq(json_get_num(r0_total, "value"), 64405.71)
  let r0_status = match proc_records[0].computed.get(status_fid) {
    Some(Object(m)) => m
    _ => abort("missing computed status")
  }
  assert_eq(json_get_bool(r0_status, "ok"), true)
  assert_eq(json_get_str(r0_status, "value"), "需总监审批")

  // Verify live formula values on seeded inventory table
  let inv_tid = wbs[1].tables[0].id
  let inv_fields = store1.list_fields(inv_tid)
  let inv_records = store1.list_records(inv_tid, inv_fields)
  let mut stock_fid = ""
  let mut alert_fid = ""
  for f in inv_fields {
    if f.name == "当前库存" {
      stock_fid = f.id
    } else if f.name == "库存预警" {
      alert_fid = f.id
    }
  }
  // Row 0: 180 + 120 - 95 = 205 >= 80 -> 库存健康
  // Row 1: 90 + 40 - 102 = 28 < 50 -> 低于安全库存
  // Row 2: 45 + 0 - 45 = 0 <= 0 -> 缺货停售
  let get_val = (rec : @tables_server.RecordItem, fid : String) => match
    rec.computed.get(fid) {
    Some(Object(m)) => m
    _ => abort("missing computed")
  }
  assert_eq(json_get_num(get_val(inv_records[0], stock_fid), "value"), 205.0)
  assert_eq(json_get_str(get_val(inv_records[0], alert_fid), "value"), "库存健康")
  assert_eq(json_get_num(get_val(inv_records[1], stock_fid), "value"), 28.0)
  assert_eq(json_get_str(get_val(inv_records[1], alert_fid), "value"), "低于安全库存")
  assert_eq(json_get_num(get_val(inv_records[2], stock_fid), "value"), 0.0)
  assert_eq(json_get_str(get_val(inv_records[2], alert_fid), "value"), "缺货停售")

  // 2. Skip-seed keeps database empty
  let db2 = "\{tmp}/empty.db"
  let store2 = @tables_server.Store::open(db2)
  defer store2.close()
  @tables_server.seed_initial_workbooks(store2, true)
  assert_eq(store2.count_workbooks(), 0)
}

///|
async test "all 5 built-in templates instantiate cleanly with zero formula errors" {
  let tmp = @fs.tmpdir(prefix="tables_tpl_")
  defer @fs.rmdir(tmp, recursive=true, allow_missing=true)
  let store = @tables_server.Store::open("\{tmp}/tpl.db")
  defer store.close()

  let metas = @tables_server.list_templates()
  assert_eq(metas.length(), 5)
  let expected_ids = [
    "procurement", "inventory", "content_calendar", "feature_tracker", "event_budget",
  ]
  for i, eid in expected_ids {
    assert_eq(metas[i].id, eid)
    let wb = @tables_server.create_workbook_with_template(
      store,
      "",
      "",
      "",
      template_id=eid,
      user_id=7,
    )
    assert_eq(wb.tables.length(), 1)
    let tid = wb.tables[0].id
    let fields = store.list_fields(tid)
    let records = store.list_records(tid, fields)
    assert_eq(fields.length(), metas[i].field_count)
    assert_eq(records.length(), metas[i].sample_rows)
    // Every formula field in every sample row must evaluate cleanly with ok == true
    for rec in records {
      for f in fields {
        if f.field_type == "formula" {
          match rec.computed.get(f.id) {
            Some(Object(m)) => assert_eq(json_get_bool(m, "ok"), true)
            _ => abort("missing formula computed value for " + f.name)
          }
        }
      }
    }
  }
}

///|
async test "store CRUD, optimistic locking 409, cascading formulas, and cycle rejection" {
  let tmp = @fs.tmpdir(prefix="tables_crud_")
  defer @fs.rmdir(tmp, recursive=true, allow_missing=true)
  let store = @tables_server.Store::open("\{tmp}/crud.db")
  defer store.close()

  let wb = store.insert_workbook("测试工作簿", "table", "描述", 10)
  let tbl = store.insert_table(wb.id, "订单表")
  let f_name = store.insert_field(
    tbl.id,
    "品名",
    "text",
    Json::object(Map([])),
    is_primary=true,
  )
  let f_price = store.insert_field(
    tbl.id,
    "单价",
    "number",
    Json::object(Map([])),
  )
  let f_qty = store.insert_field(
    tbl.id,
    "数量",
    "number",
    Json::object(Map([])),
  )
  let f_sub = store.insert_field(
    tbl.id,
    "小计",
    "formula",
    make_formula_cfg("{单价} * {数量}", "number", precision=2),
  )
  let f_tax = store.insert_field(
    tbl.id,
    "含税",
    "formula",
    make_formula_cfg("ROUND({小计} * 1.13, 2)", "currency", precision=2, currency="¥"),
  )

  // Reject self-reference cycle
  let mut self_cycle_rejected = false
  try {
    let _ = store.insert_field(
      tbl.id,
      "自引用",
      "formula",
      make_formula_cfg("{自引用} + 1", "number"),
    )
  } catch {
    BadRequest("CIRCULAR_REF", _) => self_cycle_rejected = true
    _ => ()
  }
  assert_true(self_cycle_rejected)

  // Reject indirect cycle via update_field: 小计 -> 含税 -> 小计
  let mut indirect_cycle_rejected = false
  try {
    let _ = store.update_field(
      f_sub.id,
      config=make_formula_cfg("{含税} + 10", "number"),
    )
  } catch {
    BadRequest("CIRCULAR_REF", _) => indirect_cycle_rejected = true
    _ => ()
  }
  assert_true(indirect_cycle_rejected)

  // Reject unknown field reference
  let mut unknown_rejected = false
  try {
    let _ = store.insert_field(
      tbl.id,
      "坏公式",
      "formula",
      make_formula_cfg("{不存在的列} * 2", "number"),
    )
  } catch {
    BadRequest("UNKNOWN_FIELD", _) => unknown_rejected = true
    _ => ()
  }
  assert_true(unknown_rejected)

  // Create record and verify chained formula cascade (单价*数量 -> 小计 -> 含税)
  let cells : Map[String, Json] = Map([])
  cells[f_name.id] = Json::string("服务器")
  cells[f_price.id] = Json::number(1000.0)
  cells[f_qty.id] = Json::number(3.0)
  let rec1 = store.insert_record(tbl.id, cells, 10)
  assert_eq(rec1.version, 1)
  match rec1.computed.get(f_sub.id) {
    Some(Object(m)) => assert_eq(json_get_num(m, "value"), 3000.0)
    _ => abort("missing sub")
  }
  match rec1.computed.get(f_tax.id) {
    Some(Object(m)) => assert_eq(json_get_num(m, "value"), 3390.0)
    _ => abort("missing tax")
  }

  // Optimistic lock success (version 1 -> 2)
  let patch1 : Map[String, Json] = Map([])
  patch1[f_qty.id] = Json::number(5.0)
  let rec2 = store.update_record(rec1.id, patch1, 11, expected_version=1)
  assert_eq(rec2.version, 2)
  match rec2.computed.get(f_tax.id) {
    Some(Object(m)) => assert_eq(json_get_num(m, "value"), 5650.0)
    _ => abort("missing updated tax")
  }

  // Optimistic lock conflict with stale version 1 -> Conflict("VERSION_CONFLICT", ..., Some(latest))
  let mut conflict_ok = false
  try {
    let _ = store.update_record(rec1.id, patch1, 12, expected_version=1)
  } catch {
    Conflict("VERSION_CONFLICT", _, Some(Object(latest))) =>
      conflict_ok = json_get_num(latest, "version") == 2.0
    _ => ()
  }
  assert_true(conflict_ok)

  // Field reorder
  let reordered = store.reorder_fields(
    tbl.id,
    [f_tax.id, f_sub.id, f_qty.id, f_price.id, f_name.id],
  )
  assert_eq(reordered[0].id, f_tax.id)
  assert_eq(reordered[4].id, f_name.id)

  // Cascade delete workbook removes table, fields, records
  store.delete_workbook(wb.id)
  assert_true(store.get_table(tbl.id) is None)
  assert_true(store.get_record(rec1.id) is None)
}

///|
async test "full HTTP loopback: auth, CRUD, formulas, exports, DooTask proxy, SSE, and static files" {
  let tmp = @fs.tmpdir(prefix="tables_http_")
  defer @fs.rmdir(tmp, recursive=true, allow_missing=true)

  // Prepare static directory with index.html + sample assets
  let static_dir = "\{tmp}/public"
  @fs.mkdir("\{static_dir}/assets", permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file(
    "\{static_dir}/index.html",
    "<!doctype html><div id='root'>Tables SPA</div>",
    create_mode=@fs.CreateOrTruncate,
  )
  @fs.write_file(
    "\{static_dir}/index.html.br",
    b"FAKE_BR_INDEX_HTML",
    create_mode=@fs.CreateOrTruncate,
  )
  @fs.write_file(
    "\{static_dir}/index.html.gz",
    b"\x1f\x8b\x08\x00\x00\x00\x00\x00\x00\x03\xb3\x51\x4c\xc9\x4f\x2e\xa9\x2c\x48\x55\xc8\x28\xc9\xcd\xb1\xb3\x49\xc9\x2c\x53\xc8\x4c\xb1\x55\x2f\xca\xcf\x2f\x51\xb7\x0b\x49\x4c\xca\x49\x2d\x56\x08\x0e\x70\xb4\xd1\x4f\xc9\x2c\xb3\x03\x00\x78\x41\xfd\xac\x2e\x00\x00\x00",
    create_mode=@fs.CreateOrTruncate,
  )
  @fs.write_file(
    "\{static_dir}/assets/app.js",
    "console.log('tables');",
    create_mode=@fs.CreateOrTruncate,
  )
  @fs.write_file(
    "\{static_dir}/assets/app.js.br",
    b"FAKE_BR_APP_JS",
    create_mode=@fs.CreateOrTruncate,
  )
  @fs.write_file(
    "\{static_dir}/assets/app.js.gz",
    b"\x1f\x8b\x08\x00\x00\x00\x00\x00\x00\x03\x4b\xce\xcf\x2b\xce\xcf\x49\xd5\xcb\xc9\x4f\xd7\x50\x2f\x49\x4c\xca\x49\x2d\x56\xd7\xb4\x06\x00\x7c\x60\x86\xb0\x16\x00\x00\x00",
    create_mode=@fs.CreateOrTruncate,
  )
  @fs.write_file(
    "\{static_dir}/assets/engine.wasm",
    b"\x00asm\x01\x00\x00\x00",
    create_mode=@fs.CreateOrTruncate,
  )
  @fs.write_file(
    "\{static_dir}/assets/engine.wasm.br",
    b"FAKE_BR_WASM",
    create_mode=@fs.CreateOrTruncate,
  )

  @async.with_task_group(group => {
    // 1. Mock DooTask upstream server
    let mock_dt = @http.Server(@socket.Addr::parse("127.0.0.1:0"))
    let dt_port = mock_dt.addr.port()
    let mut user_info_calls = 0
    let sent_dialog_msgs : Array[String] = []

    group.spawn_bg(no_wait=true, () => {
      defer mock_dt.close()
      mock_dt.run_forever((req, body_reader, conn) => {
        let req_body = body_reader.read_all().text()
        let auth_hdr = req.headers
          .get(@http.CaseInsensitiveString("Authorization"))
          .unwrap_or("")
        let headers : Map[@http.CaseInsensitiveString, String] = Map([])
        headers[@http.CaseInsensitiveString("Content-Type")] = "application/json"
        if req.path == "/api/users/info" {
          user_info_calls += 1
          if auth_hdr == "Bearer dta_valid_token" {
            conn.send_response(200, "OK", extra_headers=headers)
            conn.write(
              "{\"ret\":1,\"msg\":\"success\",\"data\":{\"userid\":42,\"nickname\":\"张三\",\"email\":\"zs@dootask.com\",\"userimg\":\"http://nginx/uploads/zs.png\",\"identity\":[\"admin\"],\"department\":[1],\"profession\":\"PM\",\"bot\":0,\"department_name\":\"产品\"}}",
            )
          } else {
            conn.send_response(200, "OK", extra_headers=headers)
            conn.write("{\"ret\":-1,\"msg\":\"invalid token\",\"data\":null}")
          }
        } else if req.path.has_prefix("/api/dialog/lists") {
          conn.send_response(200, "OK", extra_headers=headers)
          conn.write(
            "{\"ret\":1,\"msg\":\"success\",\"data\":{\"total\":1,\"data\":[{\"id\":88,\"name\":\"采购协同群\"}]}}",
          )
        } else if req.path == "/api/dialog/msg/sendtext" {
          sent_dialog_msgs.push(req_body)
          conn.send_response(200, "OK", extra_headers=headers)
          conn.write(
            "{\"ret\":1,\"msg\":\"success\",\"data\":{\"id\":9001,\"ok\":true}}",
          )
        } else {
          conn.send_response(404, "Not Found")
        }
        conn.end_response()
      })
    })

    // 2. Real DooTask Tables server
    let app = @tables_server.AppState::init({
      db_path: "\{tmp}/tables.db",
      static_dir,
      dootask_server: "http://127.0.0.1:\{dt_port}",
      admin_user_ids: [],
      skip_seed: false,
      dev_bypass_auth: false,
    })
    let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"))
    let port = srv.addr.port()
    let base = "http://127.0.0.1:\{port}"

    group.spawn_bg(no_wait=true, () => {
      defer app.close()
      defer srv.close()
      app.serve(srv)
    })

    // A. Public health endpoint
    let (h_resp, h_body) = @http.get("\{base}/api/health")
    assert_eq(h_resp.code, 200)
    let h_json = @json.parse(h_body.text())
    let h_data = json_get_obj(h_json, "data")
    assert_eq(json_get_str(h_data, "engine"), "moonbit-native")
    assert_eq(json_get_str(h_data, "version"), "0.2.3")

    // B. Auth required -> 401 when missing or invalid
    let (u_resp, _) = @http.get("\{base}/api/ping")
    assert_eq(u_resp.code, 401)
    let (bad_resp, _) = @http.get(
      "\{base}/api/ping",
      headers=bearer_headers("dta_bad"),
    )
    assert_eq(bad_resp.code, 401)

    // C. Valid Bearer token -> /api/ping + 60s auth cache hit
    let hdr = bearer_headers("dta_valid_token")
    let jhdr = json_bearer_headers("dta_valid_token")
    let (p_resp, p_body) = @http.get("\{base}/api/ping", headers=hdr)
    assert_eq(p_resp.code, 200)
    let p_data = json_get_obj(@json.parse(p_body.text()), "data")
    assert_eq(json_get_str(p_data, "version"), "0.2.3")
    assert_eq(json_get_num(p_data, "formula_functions"), 50.0)
    let p_user = match p_data.get("user") {
      Some(Object(u)) => u
      _ => abort("missing user")
    }
    assert_eq(json_get_num(p_user, "userid"), 42.0)
    assert_eq(json_get_str(p_user, "userimg"), "/uploads/zs.png")
    assert_eq(json_get_bool(p_user, "is_admin"), true)

    // Second authenticated request hits cache (user_info_calls stays 2: 1 failed + 1 valid)
    let (t_resp, t_body) = @http.get("\{base}/api/templates", headers=hdr)
    assert_eq(t_resp.code, 200)
    assert_eq(json_get_arr(@json.parse(t_body.text()), "data").length(), 5)
    assert_eq(user_info_calls, 2)

    // D. List seeded workbooks & create new workbook + bulk imported table
    let (w_resp, w_body) = @http.get("\{base}/api/workbooks", headers=hdr)
    assert_eq(w_resp.code, 200)
    let wbs = json_get_arr(@json.parse(w_body.text()), "data")
    assert_eq(wbs.length(), 2)

    let (cw_resp, cw_body) = @http.post(
      "\{base}/api/workbooks",
      "{\"name\":\"导入测试簿\",\"icon\":\"sheet\"}",
      headers=jhdr,
    )
    assert_eq(cw_resp.code, 201)
    let wb_id = json_get_str(json_get_obj(@json.parse(cw_body.text()), "data"), "id")

    // Bulk import table from parsed Excel/CSV payload
    let import_payload =
      #|{"name":"Excel导入表","fields":[{"key":"c0","name":"产品","type":"text"},{"key":"c1","name":"单价","type":"number"},{"key":"c2","name":"数量","type":"number"},{"key":"c3","name":"总价","type":"formula","config":{"expression":"{单价} * {数量}","format":"currency","currency":"¥"}}],"records":[{"cells":{"c0":"显卡","c1":4999,"c2":2}},{"产品":"内存","单价":699,"数量":4}]}
    let (ct_resp, ct_body) = @http.post(
      "\{base}/api/workbooks/\{wb_id}/tables",
      import_payload,
      headers=jhdr,
    )
    assert_eq(ct_resp.code, 201)
    let ct_data = json_get_obj(@json.parse(ct_body.text()), "data")
    let tbl_id = match ct_data.get("table") {
      Some(Object(tm)) => json_get_str(tm, "id")
      _ => abort("missing table")
    }
    let imported_fields = match ct_data.get("fields") {
      Some(Array(fs)) => fs
      _ => abort("missing fields")
    }
    let imported_recs = match ct_data.get("records") {
      Some(Array(rs)) => rs
      _ => abort("missing records")
    }
    assert_eq(imported_fields.length(), 4)
    assert_eq(imported_recs.length(), 2)

    // Find formula field id and verify imported row computed values
    let total_fld_id = match imported_fields[3] {
      Object(fm) => json_get_str(fm, "id")
      _ => abort("missing field")
    }
    let rec0_id = match imported_recs[0] {
      Object(rm) => {
        let comp = match rm.get("computed") {
          Some(Object(c)) => c
          _ => abort("missing computed")
        }
        let val_obj = match comp.get(total_fld_id) {
          Some(Object(v)) => v
          _ => abort("missing total computed")
        }
        assert_eq(json_get_num(val_obj, "value"), 9998.0)
        json_get_str(rm, "id")
      }
      _ => abort("missing rec0")
    }

    // E. Formula validation & functions endpoints + 400 on cycle via HTTP
    let (fv_resp, fv_body) = @http.post(
      "\{base}/api/formulas/validate",
      "{\"expression\":\"{单价} * {数量}\",\"fields\":[\"单价\",\"数量\"]}",
      headers=jhdr,
    )
    assert_eq(fv_resp.code, 200)
    assert_eq(
      json_get_bool(json_get_obj(@json.parse(fv_body.text()), "data"), "valid"),
      true,
    )

    let (ff_resp, ff_body) = @http.get("\{base}/api/formulas/functions", headers=hdr)
    assert_eq(ff_resp.code, 200)
    assert_eq(json_get_arr(@json.parse(ff_body.text()), "data").length(), 50)

    let (cyc_resp, _) = @http.post(
      "\{base}/api/tables/\{tbl_id}/fields",
      "{\"name\":\"循环列\",\"type\":\"formula\",\"config\":{\"expression\":\"{循环列} + 1\"}}",
      headers=jhdr,
    )
    assert_eq(cyc_resp.code, 400)

    // F. PATCH record with optimistic lock 409 conflict
    let (ok_patch, _) = @http.request(
      "\{base}/api/records/\{rec0_id}",
      @http.Patch,
      jhdr,
      "{\"cells\":{},\"version\":1}",
    )
    assert_eq(ok_patch.code, 200)
    let (conflict_patch, conflict_body) = @http.request(
      "\{base}/api/records/\{rec0_id}",
      @http.Patch,
      jhdr,
      "{\"cells\":{},\"version\":1}",
    )
    assert_eq(conflict_patch.code, 409)
    let err_obj = json_get_obj(@json.parse(conflict_body.text()), "error")
    assert_eq(json_get_str(err_obj, "code"), "VERSION_CONFLICT")
    assert_true(err_obj.get("latest") is Some(_))

    // G. Export relay: POST base64 -> GET raw bytes -> second GET 404
    let (ex_resp, ex_body) = @http.post(
      "\{base}/api/exports",
      "{\"filename\":\"report.xlsx\",\"content_base64\":\"UEsDBBQAAAAI\",\"mime\":\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\"}",
      headers=jhdr,
    )
    assert_eq(ex_resp.code, 201)
    let ex_data = json_get_obj(@json.parse(ex_body.text()), "data")
    let ex_token = json_get_str(ex_data, "token")
    assert_eq(
      json_get_str(ex_data, "download_path"),
      "/apps/tables/api/exports/\{ex_token}",
    )

    let (dl_resp, dl_body) = @http.get("\{base}/api/exports/\{ex_token}")
    assert_eq(dl_resp.code, 200)
    assert_eq(
      dl_resp.headers.get(@http.CaseInsensitiveString("Content-Type")),
      Some("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
    )
    assert_true(
      dl_resp.headers
        .get(@http.CaseInsensitiveString("Content-Disposition"))
        .unwrap_or("")
        .contains("report.xlsx"),
    )
    assert_eq(dl_body.binary(), b"PK\x03\x04\x14\x00\x00\x00\x08")

    // Still downloadable within 60s TTL (multi-client / download-manager safe), unknown token -> 404
    let (dl2_resp, _) = @http.get("\{base}/api/exports/\{ex_token}")
    assert_eq(dl2_resp.code, 200)
    let (dl_missing, _) = @http.get("\{base}/api/exports/nonexistent_tok")
    assert_eq(dl_missing.code, 404)

    // H. DooTask collaboration helpers: dialogs + share-dialog
    let (dlg_resp, dlg_body) = @http.get("\{base}/api/dootask/dialogs", headers=hdr)
    assert_eq(dlg_resp.code, 200)
    assert_true(dlg_body.text().contains("采购协同群"))

    let (sh_resp, _) = @http.post(
      "\{base}/api/tables/\{tbl_id}/share-dialog",
      "{\"dialog_id\":88,\"title\":\"采购汇总\",\"summary\":\"共 2 条记录，总计 ¥12,794\"}",
      headers=jhdr,
    )
    assert_eq(sh_resp.code, 200)
    assert_eq(sent_dialog_msgs.length(), 1)
    assert_true(sent_dialog_msgs[0].contains("采购汇总"))

    // I. Real-time SSE: issue token -> connect stream -> create record -> receive live event
    let (st_resp, st_body) = @http.post("\{base}/api/sse-token", "{}", headers=jhdr)
    assert_eq(st_resp.code, 200)
    let sse_tok = json_get_str(
      json_get_obj(@json.parse(st_body.text()), "data"),
      "token",
    )
    let (sse_resp, sse_client) = @http.get_stream(
      "\{base}/api/tables/\{tbl_id}/events?token=\{sse_tok}",
    )
    defer sse_client.close()
    assert_eq(sse_resp.code, 200)
    let first_chunk = sse_client.read_until("\n\n").unwrap_or("")
    assert_true(first_chunk.contains("event: connected"))
    assert_true(first_chunk.contains(tbl_id))

    // Trigger a record creation and verify SSE subscriber receives record.created
    let (cr_resp, _) = @http.post(
      "\{base}/api/tables/\{tbl_id}/records",
      "{\"cells\":{}}",
      headers=jhdr,
    )
    assert_eq(cr_resp.code, 201)
    let event_chunk = sse_client.read_until("\n\n").unwrap_or("")
    assert_true(event_chunk.contains("event: record.created"))

    // J. Static file server + MIME types + SPA fallback + traversal guard
    let (idx_resp, idx_body) = @http.get("\{base}/")
    assert_eq(idx_resp.code, 200)
    assert_true(idx_body.text().contains("Tables SPA"))

    let (spa_resp, spa_body) = @http.get("\{base}/workbooks/wb_999")
    assert_eq(spa_resp.code, 200)
    assert_true(spa_body.text().contains("Tables SPA"))

    let (js_resp, _) = @http.get("\{base}/assets/app.js")
    assert_eq(js_resp.code, 200)
    assert_true(
      js_resp.headers
        .get(@http.CaseInsensitiveString("Content-Type"))
        .unwrap_or("")
        .contains("javascript"),
    )

    let (wasm_resp, _) = @http.get("\{base}/assets/engine.wasm")
    assert_eq(wasm_resp.code, 200)
    assert_eq(
      wasm_resp.headers.get(@http.CaseInsensitiveString("Content-Type")),
      Some("application/wasm"),
    )

    let (miss_asset, _) = @http.get("\{base}/assets/does-not-exist.js")
    assert_eq(miss_asset.code, 404)

    let (trav_resp, _) = @http.get("\{base}/%2e%2e/etc/passwd")
    assert_eq(trav_resp.code, 400)

    // J2. Pre-compressed .br / .gz negotiation, ;q=0 handling, Vary, Content-Type preservation
    let br_hdr : Map[@http.CaseInsensitiveString, String] = Map([])
    br_hdr[@http.CaseInsensitiveString("Accept-Encoding")] = "gzip, deflate, br"
    let (js_br_resp, js_br_body) = @http.get(
      "\{base}/assets/app.js",
      headers=br_hdr,
    )
    assert_eq(js_br_resp.code, 200)
    assert_eq(
      js_br_resp.headers.get(@http.CaseInsensitiveString("Content-Encoding")),
      Some("br"),
    )
    assert_eq(
      js_br_resp.headers.get(@http.CaseInsensitiveString("Vary")),
      Some("Accept-Encoding"),
    )
    assert_eq(
      js_br_resp.headers.get(@http.CaseInsensitiveString("Content-Type")),
      Some("application/javascript; charset=utf-8"),
    )
    assert_eq(js_br_body.binary(), b"FAKE_BR_APP_JS")

    // Prefer gzip when br is explicitly rejected via ;q=0
    let gz_hdr : Map[@http.CaseInsensitiveString, String] = Map([])
    gz_hdr[@http.CaseInsensitiveString("Accept-Encoding")] = "br;q=0, gzip;q=0.8"
    let (js_gz_resp, js_gz_body) = @http.get(
      "\{base}/assets/app.js",
      headers=gz_hdr,
    )
    assert_eq(js_gz_resp.code, 200)
    assert_eq(
      js_gz_resp.headers.get(@http.CaseInsensitiveString("Content-Encoding")),
      Some("gzip"),
    )
    assert_eq(
      js_gz_resp.headers.get(@http.CaseInsensitiveString("Vary")),
      Some("Accept-Encoding"),
    )
    assert_eq(
      js_gz_resp.headers.get(@http.CaseInsensitiveString("Content-Type")),
      Some("application/javascript; charset=utf-8"),
    )
    assert_eq(
      js_gz_body.binary(),
      b"\x1f\x8b\x08\x00\x00\x00\x00\x00\x00\x03\x4b\xce\xcf\x2b\xce\xcf\x49\xd5\xcb\xc9\x4f\xd7\x50\x2f\x49\x4c\xca\x49\x2d\x56\xd7\xb4\x06\x00\x7c\x60\x86\xb0\x16\x00\x00\x00",
    )

    // Both br and gzip rejected -> raw uncompressed file, Vary still set, no Content-Encoding
    let none_hdr : Map[@http.CaseInsensitiveString, String] = Map([])
    none_hdr[@http.CaseInsensitiveString("Accept-Encoding")] = "br;q=0, gzip;q=0.0"
    let (js_raw_resp, js_raw_body) = @http.get(
      "\{base}/assets/app.js",
      headers=none_hdr,
    )
    assert_eq(js_raw_resp.code, 200)
    assert_eq(
      js_raw_resp.headers.get(@http.CaseInsensitiveString("Content-Encoding")),
      None,
    )
    assert_eq(
      js_raw_resp.headers.get(@http.CaseInsensitiveString("Vary")),
      Some("Accept-Encoding"),
    )
    assert_eq(js_raw_body.text(), "console.log('tables');")

    // SPA fallback & wasm also negotiate .br and preserve MIME
    let (spa_br_resp, spa_br_body) = @http.get(
      "\{base}/s/share_tok_123",
      headers=br_hdr,
    )
    assert_eq(spa_br_resp.code, 200)
    assert_eq(
      spa_br_resp.headers.get(@http.CaseInsensitiveString("Content-Encoding")),
      Some("br"),
    )
    assert_eq(
      spa_br_resp.headers.get(@http.CaseInsensitiveString("Content-Type")),
      Some("text/html; charset=utf-8"),
    )
    assert_eq(
      spa_br_resp.headers.get(@http.CaseInsensitiveString("Cache-Control")),
      Some("no-cache"),
    )
    assert_eq(spa_br_body.binary(), b"FAKE_BR_INDEX_HTML")

    let (wasm_br_resp, wasm_br_body) = @http.get(
      "\{base}/assets/engine.wasm",
      headers=br_hdr,
    )
    assert_eq(wasm_br_resp.code, 200)
    assert_eq(
      wasm_br_resp.headers.get(@http.CaseInsensitiveString("Content-Encoding")),
      Some("br"),
    )
    assert_eq(
      wasm_br_resp.headers.get(@http.CaseInsensitiveString("Content-Type")),
      Some("application/wasm"),
    )
    assert_eq(wasm_br_body.binary(), b"FAKE_BR_WASM")

    // K. Additional CRUD endpoints over HTTP: batch records, batch-delete, workbook/table/field PATCH & DELETE
    let (br_resp, br_body) = @http.post(
      "\{base}/api/tables/\{tbl_id}/records/batch",
      "{\"rows\":[{\"cells\":{}},{\"cells\":{}}]}",
      headers=jhdr,
    )
    assert_eq(br_resp.code, 201)
    assert_eq(
      json_get_num(json_get_obj(@json.parse(br_body.text()), "data"), "created"),
      2.0,
    )

    let (bd_resp, bd_body) = @http.post(
      "\{base}/api/tables/\{tbl_id}/records/batch-delete",
      "{\"ids\":[\"\{rec0_id}\"]}",
      headers=jhdr,
    )
    assert_eq(bd_resp.code, 200)
    assert_eq(
      json_get_num(json_get_obj(@json.parse(bd_body.text()), "data"), "deleted"),
      1.0,
    )

    let (pw_resp, pw_body) = @http.request(
      "\{base}/api/workbooks/\{wb_id}",
      @http.Patch,
      jhdr,
      "{\"name\":\"已重命名工作簿\"}",
    )
    assert_eq(pw_resp.code, 200)
    assert_eq(
      json_get_str(json_get_obj(@json.parse(pw_body.text()), "data"), "name"),
      "已重命名工作簿",
    )

    let (pt_resp, _) = @http.request(
      "\{base}/api/tables/\{tbl_id}",
      @http.Patch,
      jhdr,
      "{\"name\":\"已重命名数据表\",\"views\":[{\"id\":\"v1\",\"type\":\"grid\",\"name\":\"主视图\"}]}",
    )
    assert_eq(pt_resp.code, 200)

    let (df_resp, _) = @http.request(
      "\{base}/api/fields/\{total_fld_id}",
      @http.Delete,
      hdr,
      "",
    )
    assert_eq(df_resp.code, 200)

    let (dt_resp, _) = @http.request(
      "\{base}/api/tables/\{tbl_id}",
      @http.Delete,
      hdr,
      "",
    )
    assert_eq(dt_resp.code, 200)

    let (dw_resp, _) = @http.request(
      "\{base}/api/workbooks/\{wb_id}",
      @http.Delete,
      hdr,
      "",
    )
    assert_eq(dw_resp.code, 200)
  })
}

///|
test "SHA-256 test vectors, share password hashing, and image cell normalization" {
  // Standard FIPS 180-4 SHA-256 vectors
  assert_eq(
    @tables_server.sha256_hex(""),
    "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  )
  assert_eq(
    @tables_server.sha256_hex("abc"),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  )
  assert_eq(
    @tables_server.sha256_hex(
      "abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq",
    ),
    "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
  )

  // Salted password hash & constant-time verify
  let h1 = @tables_server.hash_share_password("p@ssw0rd!")
  assert_true(h1.has_prefix("sha256$"))
  assert_true(@tables_server.verify_share_password(h1, "p@ssw0rd!"))
  assert_false(@tables_server.verify_share_password(h1, "wrong"))
  assert_false(@tables_server.verify_share_password("invalid", "p@ssw0rd!"))

  // Image cell normalization: single string, string[], object[], empty/null
  assert_true(@tables_server.is_valid_field_type("image"))
  let norm1 = @tables_server.normalize_image_cell(
    Json::string("https://cdn.example.com/a.png"),
  )
  assert_eq(norm1.stringify(), "[{\"url\":\"https://cdn.example.com/a.png\"}]")

  let norm2 = @tables_server.normalize_image_cell(
    Json::array([
      Json::string("https://cdn.example.com/1.png"),
      Json::string("  "),
      @json.parse("{\"url\":\"https://cdn.example.com/2.png\",\"path\":\"/u/2.png\",\"name\":\"two.png\"}"),
    ]),
  )
  match norm2 {
    Array(arr) => {
      assert_eq(arr.length(), 2)
      match arr[1] {
        Object(m) => {
          assert_eq(json_get_str(m, "url"), "https://cdn.example.com/2.png")
          assert_eq(json_get_str(m, "path"), "/u/2.png")
          assert_eq(json_get_str(m, "name"), "two.png")
        }
        _ => abort("expected image object")
      }
    }
    _ => abort("expected image array")
  }
  assert_eq(@tables_server.normalize_image_cell(Json::null()).stringify(), "[]")
}

///|
async test "idempotent 0.1.0 -> 0.2.0 SQLite migration preserves existing data" {
  let tmp = @fs.tmpdir(prefix="tables_mig_")
  defer @fs.rmdir(tmp, recursive=true, allow_missing=true)
  let db_path = "\{tmp}/legacy_010.db"

  // Create a genuine 0.1.0 schema database WITHOUT format_rules_json or table_shares
  let raw_conn = @sqlite3.Connection::open(db_path)
  let legacy_sql =
    #|CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    #|CREATE TABLE workbooks (id TEXT PRIMARY KEY, name TEXT NOT NULL, icon TEXT NOT NULL DEFAULT 'table', description TEXT NOT NULL DEFAULT '', created_by INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    #|CREATE TABLE tables (id TEXT PRIMARY KEY, workbook_id TEXT NOT NULL, name TEXT NOT NULL, views_json TEXT NOT NULL DEFAULT '[]', sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    #|CREATE TABLE fields (id TEXT PRIMARY KEY, table_id TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL, config_json TEXT NOT NULL DEFAULT '{}', width INTEGER NOT NULL DEFAULT 150, sort_order INTEGER NOT NULL DEFAULT 0, is_primary INTEGER NOT NULL DEFAULT 0);
    #|CREATE TABLE records (id TEXT PRIMARY KEY, table_id TEXT NOT NULL, cells_json TEXT NOT NULL DEFAULT '{}', linked_task_id INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1, sort_order INTEGER NOT NULL DEFAULT 0, created_by INTEGER NOT NULL DEFAULT 0, updated_by INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    #|INSERT INTO meta VALUES ('schema_version', '1');
    #|INSERT INTO workbooks VALUES ('wb_old', '历史工作簿', 'table', '0.1.0 数据', 1, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');
    #|INSERT INTO tables VALUES ('tbl_old', 'wb_old', '历史数据表', '[]', 0, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');
    #|INSERT INTO fields VALUES ('fld_old', 'tbl_old', '名称', 'text', '{}', 180, 0, 1);
    #|INSERT INTO records VALUES ('rec_old', 'tbl_old', '{"fld_old":"保留记录"}', 0, 3, 0, 1, 1, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');
  let mut rem : StringView = legacy_sql[:]
  while true {
    match raw_conn.prepare_next(rem) {
      None => break
      Some((stmt, rest)) => {
        while stmt.step() {
          ()
        }
        stmt.finalize()
        rem = rest
      }
    }
  }
  raw_conn.close()

  // First open migrates 0.1.0 -> 0.2.0 safely
  let store1 = @tables_server.Store::open(db_path)
  let tbl1 = store1.get_table("tbl_old").unwrap()
  assert_eq(tbl1.name, "历史数据表")
  assert_eq(tbl1.format_rules.stringify(), "[]")
  let fields1 = store1.list_fields("tbl_old")
  let recs1 = store1.list_records("tbl_old", fields1)
  assert_eq(recs1.length(), 1)
  assert_eq(recs1[0].id, "rec_old")
  assert_eq(recs1[0].version, 3)
  assert_eq(json_get_str(recs1[0].cells, "fld_old"), "保留记录")
  // Can now persist format_rules and table_shares on migrated table
  let _ = store1.update_table(
    "tbl_old",
    format_rules=@json.parse(
      "[{\"id\":\"r1\",\"name\":\"规则\",\"expression\":\"TRUE\",\"target_field_id\":null,\"style\":\"amber\",\"enabled\":true}]",
    ),
  )
  let sh = store1.upsert_share("tbl_old", enabled=true, user_id=1)
  assert_true(sh.enabled)
  store1.close()

  // Second open is completely idempotent and preserves migrated data
  let store2 = @tables_server.Store::open(db_path)
  defer store2.close()
  let tbl2 = store2.get_table("tbl_old").unwrap()
  match tbl2.format_rules {
    Array(rules) => assert_eq(rules.length(), 1)
    _ => abort("expected persisted format_rules")
  }
  assert_true(store2.get_share_by_table("tbl_old") is Some(_))
}

///|
async test "v0.2.0 seeded templates have valid format_rules and multi-views with hidden_field_ids" {
  let tmp = @fs.tmpdir(prefix="tables_v02_tpl_")
  defer @fs.rmdir(tmp, recursive=true, allow_missing=true)
  let store = @tables_server.Store::open("\{tmp}/tpl.db")
  defer store.close()

  @tables_server.seed_initial_workbooks(store, false)
  let wbs = store.list_workbooks()
  assert_eq(wbs.length(), 2)

  // Procurement: 3 saved views + 2 format_rules including {含税总价} > 20000 -> amber
  let proc_tbl = store.get_table(wbs[0].tables[0].id).unwrap()
  let proc_fields = store.list_fields(proc_tbl.id)
  let proc_field_names = proc_fields.map(f => f.name)
  match proc_tbl.views {
    Array(vs) => {
      assert_eq(vs.length(), 3)
      for v in vs {
        match v {
          Object(vm) => assert_true(vm.get("hidden_field_ids") is Some(Array(_)))
          _ => abort("expected view object")
        }
      }
    }
    _ => abort("expected views array")
  }
  match proc_tbl.format_rules {
    Array(rules) => {
      assert_true(rules.length() >= 1)
      let mut found_budget = false
      for r in rules {
        match r {
          Object(rm) => {
            let expr = json_get_str(rm, "expression")
            let val = @formula.validate_formula(expr, proc_field_names)
            assert_true(val.valid)
            if expr.contains("含税总价") && json_get_str(rm, "style") == "amber" {
              found_budget = true
            }
          }
          _ => abort("expected rule object")
        }
      }
      assert_true(found_budget)
    }
    _ => abort("expected format_rules array")
  }

  // Inventory: 3 saved views + format_rules including {当前库存} < {安全库存} -> red
  let inv_tbl = store.get_table(wbs[1].tables[0].id).unwrap()
  let inv_fields = store.list_fields(inv_tbl.id)
  let inv_field_names = inv_fields.map(f => f.name)
  match inv_tbl.views {
    Array(vs) => assert_eq(vs.length(), 3)
    _ => abort("expected inventory views array")
  }
  match inv_tbl.format_rules {
    Array(rules) => {
      let mut found_low = false
      for r in rules {
        match r {
          Object(rm) => {
            let expr = json_get_str(rm, "expression")
            let val = @formula.validate_formula(expr, inv_field_names)
            assert_true(val.valid)
            if expr.contains("当前库存") &&
              expr.contains("安全库存") &&
              json_get_str(rm, "style") == "red" {
              found_low = true
            }
          }
          _ => abort("expected rule object")
        }
      }
      assert_true(found_low)
    }
    _ => abort("expected inventory format_rules array")
  }
}

///|
async test "v0.2.0 HTTP e2e: image field, AI field-name writes, query/aggregation, format_rules, and public share lifecycle" {
  let tmp = @fs.tmpdir(prefix="tables_v02_http_")
  defer @fs.rmdir(tmp, recursive=true, allow_missing=true)

  @async.with_task_group(group => {
    let app = @tables_server.AppState::init({
      db_path: "\{tmp}/tables.db",
      static_dir: tmp,
      dootask_server: "http://127.0.0.1:9",
      admin_user_ids: [1],
      skip_seed: false,
      dev_bypass_auth: true,
    })
    let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"))
    let base = "http://127.0.0.1:\{srv.addr.port()}"
    group.spawn_bg(no_wait=true, () => {
      defer app.close()
      defer srv.close()
      app.serve(srv)
    })

    let jhdr = json_bearer_headers("dev_bypass")
    let hdr = bearer_headers("dev_bypass")

    // Locate seeded procurement table
    let (_, w_body) = @http.get("\{base}/api/workbooks", headers=hdr)
    let wbs = json_get_arr(@json.parse(w_body.text()), "data")
    let proc_tid = match wbs[0] {
      Object(wm) =>
        match wm.get("tables") {
          Some(Array(ts)) =>
            match ts[0] {
              Object(tm) => json_get_str(tm, "id")
              _ => abort("missing table")
            }
          _ => abort("missing tables")
        }
      _ => abort("missing workbook")
    }

    // 1. Add image field, multi_select field, member field, and formula referencing image field
    let (img_f_resp, img_f_body) = @http.post(
      "\{base}/api/tables/\{proc_tid}/fields",
      "{\"name\":\"凭证图片\",\"type\":\"image\"}",
      headers=jhdr,
    )
    assert_eq(img_f_resp.code, 201)
    let img_fid = json_get_str(
      json_get_obj(@json.parse(img_f_body.text()), "data"),
      "id",
    )

    let (img_fml_resp, img_fml_body) = @http.post(
      "\{base}/api/tables/\{proc_tid}/fields",
      "{\"name\":\"图片状态\",\"type\":\"formula\",\"config\":{\"expression\":\"IF(EMPTY({凭证图片}), \\\"无图\\\", {凭证图片})\",\"format\":\"text\"}}",
      headers=jhdr,
    )
    assert_eq(img_fml_resp.code, 201)
    let img_fml_fid = json_get_str(
      json_get_obj(@json.parse(img_fml_body.text()), "data"),
      "id",
    )

    let (ms_resp, ms_body) = @http.post(
      "\{base}/api/tables/\{proc_tid}/fields",
      "{\"name\":\"Tags\",\"type\":\"multi_select\",\"config\":{\"options\":[{\"id\":\"t_urg\",\"label\":\"加急\",\"color\":\"red\"},{\"id\":\"t_cap\",\"label\":\"固定资产\",\"color\":\"blue\"}]}}",
      headers=jhdr,
    )
    assert_eq(ms_resp.code, 201)
    let ms_fid = json_get_str(
      json_get_obj(@json.parse(ms_body.text()), "data"),
      "id",
    )

    let (mem_resp, _) = @http.post(
      "\{base}/api/tables/\{proc_tid}/fields",
      "{\"name\":\"负责人\",\"type\":\"member\"}",
      headers=jhdr,
    )
    assert_eq(mem_resp.code, 201)

    // 2. AI-friendly record creation using field names (exact + CI trimmed), select labels, multi_select labels, and image string
    let ai_rec_payload =
      #|{"cells":{"采购项目":"AI 算力卡采购","供应商":"英伟达渠道","品类":"硬件设备","单价":25000,"数量":2,"折扣":0.1,"审批状态":"待审批","  tags  ":["加急","固定资产"],"凭证图片":"https://cdn.example.com/gpu.png","负责人":[{"userid":7,"nickname":"李四","userimg":"/u/7.png","email":"secret@corp.com"}]}}
    let (cr_resp, cr_body) = @http.post(
      "\{base}/api/tables/\{proc_tid}/records",
      ai_rec_payload,
      headers=jhdr,
    )
    assert_eq(cr_resp.code, 201)
    let rec_data = json_get_obj(@json.parse(cr_body.text()), "data")
    let ai_rec_id = json_get_str(rec_data, "id")
    let rec_cells = match rec_data.get("cells") {
      Some(Object(c)) => c
      _ => abort("missing cells")
    }
    // Verify multi_select labels mapped to IDs
    match rec_cells.get(ms_fid) {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 2)
        assert_eq(arr[0], Json::string("t_urg"))
        assert_eq(arr[1], Json::string("t_cap"))
      }
      _ => abort("expected mapped multi_select ids")
    }
    // Verify image URL string normalized to Array<{url}>
    match rec_cells.get(img_fid) {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 1)
        match arr[0] {
          Object(im) =>
            assert_eq(json_get_str(im, "url"), "https://cdn.example.com/gpu.png")
          _ => abort("expected image object")
        }
      }
      _ => abort("expected normalized image array")
    }
    // Verify formula over image field evaluated cleanly
    let rec_computed = match rec_data.get("computed") {
      Some(Object(c)) => c
      _ => abort("missing computed")
    }
    match rec_computed.get(img_fml_fid) {
      Some(Object(v)) =>
        assert_eq(json_get_str(v, "value"), "https://cdn.example.com/gpu.png")
      _ => abort("missing image formula computed value")
    }

    // 3. AI-friendly PATCH using field name + select label + image array of strings
    let (pr_resp, pr_body) = @http.request(
      "\{base}/api/records/\{ai_rec_id}",
      @http.Patch,
      jhdr,
      "{\"cells\":{\"审批状态\":\"已批准\",\"凭证图片\":[\"https://cdn.example.com/a.png\",\"https://cdn.example.com/b.png\"]}}",
    )
    assert_eq(pr_resp.code, 200)
    let pr_cells = match json_get_obj(@json.parse(pr_body.text()), "data").get("cells") {
      Some(Object(c)) => c
      _ => abort("missing patched cells")
    }
    match pr_cells.get(img_fid) {
      Some(Array(arr)) => assert_eq(arr.length(), 2)
      _ => abort("expected 2 normalized images")
    }

    // 4. AI-friendly batch create using field names & select labels
    let (br_resp, br_body) = @http.post(
      "\{base}/api/tables/\{proc_tid}/records/batch",
      "{\"rows\":[{\"cells\":{\"采购项目\":\"批量服务器\",\"品类\":\"硬件设备\",\"单价\":10000,\"数量\":1,\"折扣\":0,\"审批状态\":\"待审批\"}}]}",
      headers=jhdr,
    )
    assert_eq(br_resp.code, 201)
    assert_eq(
      json_get_num(json_get_obj(@json.parse(br_body.text()), "data"), "created"),
      1.0,
    )

    // 5. POST /api/tables/:id/query — filter on select label + computed formula column, sort desc, group_by, aggregations
    let query_body =
      #|{"filters":[{"field":"品类","operator":"eq","value":"硬件设备"},{"field":"含税总价","operator":"gt","value":20000}],"sort":{"field":"含税总价","direction":"desc"},"group_by":"审批状态","aggregations":[{"field":"含税总价","op":"sum"},{"field":"含税总价","op":"avg"},{"field":"含税总价","op":"min"},{"field":"含税总价","op":"max"},{"field":"采购项目","op":"count"},{"field":"关联任务","op":"empty"}],"limit":10,"offset":0,"include_records":true}
    let (q_resp, q_body) = @http.post(
      "\{base}/api/tables/\{proc_tid}/query",
      query_body,
      headers=jhdr,
    )
    assert_eq(q_resp.code, 200)
    let q_data = json_get_obj(@json.parse(q_body.text()), "data")
    assert_eq(json_get_num(q_data, "total"), 8.0)
    // Matched hardware items with 含税总价 > 20000: MacBook (64405.71) + AI 算力卡 (25000*2*0.9*1.13 = 50850.0)
    assert_eq(json_get_num(q_data, "matched"), 2.0)
    let q_aggs = match q_data.get("aggregations") {
      Some(Object(a)) => a
      _ => abort("missing aggregations")
    }
    assert_eq(json_get_num(q_aggs, "含税总价.sum"), 115255.71)
    assert_eq(json_get_num(q_aggs, "含税总价.max"), 64405.71)
    assert_eq(json_get_num(q_aggs, "含税总价.min"), 50850.0)
    assert_eq(json_get_num(q_aggs, "采购项目.count"), 2.0)
    assert_eq(json_get_num(q_aggs, "关联任务.empty"), 2.0)

    let q_groups = match q_data.get("groups") {
      Some(Array(g)) => g
      _ => abort("missing groups")
    }
    assert_eq(q_groups.length(), 2)

    let q_recs = match q_data.get("records") {
      Some(Array(rs)) => rs
      _ => abort("missing query records")
    }
    assert_eq(q_recs.length(), 2)
    // Sorted desc: first is MacBook (64405.71), second is AI 算力卡 (50850)
    let r0_vals = match q_recs[0] {
      Object(rm) =>
        match rm.get("values") {
          Some(Object(v)) => v
          _ => abort("missing values")
        }
      _ => abort("expected record obj")
    }
    assert_eq(json_get_str(r0_vals, "品类"), "硬件设备")
    assert_eq(json_get_num(r0_vals, "含税总价"), 64405.71)
    assert_eq(json_get_str(r0_vals, "预算状态"), "需总监审批")

    // Query with include_records: false and keyword search
    let (q2_resp, q2_body) = @http.post(
      "\{base}/api/tables/\{proc_tid}/query",
      "{\"keyword\":\"需总监审批\",\"include_records\":false,\"aggregations\":[{\"field\":\"含税总价\",\"op\":\"sum\"}]}",
      headers=jhdr,
    )
    assert_eq(q2_resp.code, 200)
    let q2_data = json_get_obj(@json.parse(q2_body.text()), "data")
    assert_true(json_get_num(q2_data, "matched") >= 3.0)
    match q2_data.get("records") {
      Some(Array(rs)) => assert_eq(rs.length(), 0)
      _ => abort("expected empty records when include_records=false")
    }

    // 6. format_rules persistence via PATCH /api/tables/:id + GET /api/tables/:id
    let (pf_resp, _) = @http.request(
      "\{base}/api/tables/\{proc_tid}",
      @http.Patch,
      jhdr,
      "{\"format_rules\":[{\"id\":\"r_custom\",\"name\":\"自定义预警\",\"expression\":\"{含税总价} > 50000\",\"target_field_id\":null,\"style\":\"purple\",\"enabled\":true}]}",
    )
    assert_eq(pf_resp.code, 200)
    let (gt_resp, gt_body) = @http.get("\{base}/api/tables/\{proc_tid}", headers=hdr)
    assert_eq(gt_resp.code, 200)
    let gt_data = json_get_obj(@json.parse(gt_body.text()), "data")
    match gt_data.get("format_rules") {
      Some(Array(rules)) => {
        assert_eq(rules.length(), 1)
        match rules[0] {
          Object(rm) => assert_eq(json_get_str(rm, "id"), "r_custom")
          _ => abort("expected rule object")
        }
      }
      _ => abort("expected format_rules on GET /api/tables/:id")
    }

    // 7. Full Public Share Lifecycle
    // 7a. Initial GET share -> disabled
    let (sh0_resp, sh0_body) = @http.get(
      "\{base}/api/tables/\{proc_tid}/share",
      headers=hdr,
    )
    assert_eq(sh0_resp.code, 200)
    assert_eq(
      json_get_bool(json_get_obj(@json.parse(sh0_body.text()), "data"), "enabled"),
      false,
    )

    // 7b. Enable with password & view_id
    let (sh1_resp, sh1_body) = @http.request(
      "\{base}/api/tables/\{proc_tid}/share",
      @http.Put,
      jhdr,
      "{\"enabled\":true,\"password\":\"topsecret\",\"view_id\":\"view_grid\",\"allow_export\":true}",
    )
    assert_eq(sh1_resp.code, 200)
    let sh1 = json_get_obj(@json.parse(sh1_body.text()), "data")
    assert_eq(json_get_bool(sh1, "enabled"), true)
    assert_eq(json_get_bool(sh1, "has_password"), true)
    let tok1 = json_get_str(sh1, "token")
    assert_eq(json_get_str(sh1, "share_path"), "/apps/tables/s/\{tok1}")

    // 7c. Missing password -> 403 PASSWORD_REQUIRED with table_name
    let (pub_no_pw, pub_no_pw_body) = @http.get("\{base}/api/public/tables/\{tok1}")
    assert_eq(pub_no_pw.code, 403)
    let no_pw_err = json_get_obj(@json.parse(pub_no_pw_body.text()), "error")
    assert_eq(json_get_str(no_pw_err, "code"), "PASSWORD_REQUIRED")
    assert_eq(json_get_str(no_pw_err, "table_name"), "采购申请明细")

    // 7d. Wrong password -> 403 INVALID_PASSWORD with table_name
    let (pub_bad_pw, pub_bad_pw_body) = @http.get(
      "\{base}/api/public/tables/\{tok1}?password=wrong",
    )
    assert_eq(pub_bad_pw.code, 403)
    let bad_pw_err = json_get_obj(@json.parse(pub_bad_pw_body.text()), "error")
    assert_eq(json_get_str(bad_pw_err, "code"), "INVALID_PASSWORD")
    assert_eq(json_get_str(bad_pw_err, "table_name"), "采购申请明细")

    // 7e. Valid password via X-Share-Password -> 200 + stripped member emails + computed formulas + format_rules
    let pw_hdr : Map[@http.CaseInsensitiveString, String] = Map([])
    pw_hdr[@http.CaseInsensitiveString("X-Share-Password")] = "topsecret"
    let (pub_ok, pub_ok_body) = @http.get(
      "\{base}/api/public/tables/\{tok1}",
      headers=pw_hdr,
    )
    assert_eq(pub_ok.code, 200)
    let pub_text = pub_ok_body.text()
    assert_false(pub_text.contains("secret@corp.com"))
    assert_true(pub_text.contains("李四"))
    let pub_data = json_get_obj(@json.parse(pub_text), "data")
    match pub_data.get("table") {
      Some(Object(tm)) => assert_eq(json_get_str(tm, "name"), "采购申请明细")
      _ => abort("missing public table meta")
    }
    match pub_data.get("format_rules") {
      Some(Array(rs)) => assert_eq(rs.length(), 1)
      _ => abort("missing public format_rules")
    }
    match pub_data.get("share") {
      Some(Object(sm)) => {
        assert_eq(json_get_str(sm, "view_id"), "view_grid")
        assert_eq(json_get_bool(sm, "allow_export"), true)
      }
      _ => abort("missing public share meta")
    }

    // 7f. Valid password via query param ?password= + view_pending filter applied
    let (sh_view_resp, _) = @http.request(
      "\{base}/api/tables/\{proc_tid}/share",
      @http.Put,
      jhdr,
      "{\"view_id\":\"view_pending\"}",
    )
    assert_eq(sh_view_resp.code, 200)
    let (pub_q, pub_q_body) = @http.get(
      "\{base}/api/public/tables/\{tok1}?password=topsecret",
    )
    assert_eq(pub_q.code, 200)
    let pub_q_recs = match json_get_obj(@json.parse(pub_q_body.text()), "data").get("records") {
      Some(Array(rs)) => rs
      _ => abort("missing public filtered records")
    }
    // Pending records: 2 seeded + 1 batch = 3 (total is 8)
    assert_eq(pub_q_recs.length(), 3)

    // 7g. Rotate token -> old token 404, new token works
    let (rot_resp, rot_body) = @http.post(
      "\{base}/api/tables/\{proc_tid}/share/rotate",
      "{}",
      headers=jhdr,
    )
    assert_eq(rot_resp.code, 200)
    let tok2 = json_get_str(
      json_get_obj(@json.parse(rot_body.text()), "data"),
      "token",
    )
    assert_true(tok2 != tok1)
    let (old_tok_resp, old_tok_body) = @http.get(
      "\{base}/api/public/tables/\{tok1}?password=topsecret",
    )
    assert_eq(old_tok_resp.code, 404)
    assert_eq(
      json_get_str(json_get_obj(@json.parse(old_tok_body.text()), "error"), "code"),
      "SHARE_NOT_FOUND",
    )
    let (new_tok_resp, _) = @http.get(
      "\{base}/api/public/tables/\{tok2}?password=topsecret",
    )
    assert_eq(new_tok_resp.code, 200)

    // 7h. Clear password + set past expires_at -> 410 SHARE_EXPIRED
    let (exp_resp, exp_body) = @http.request(
      "\{base}/api/tables/\{proc_tid}/share",
      @http.Put,
      jhdr,
      "{\"clear_password\":true,\"expires_at\":\"2020-01-01T00:00:00Z\"}",
    )
    assert_eq(exp_resp.code, 200)
    assert_eq(
      json_get_bool(json_get_obj(@json.parse(exp_body.text()), "data"), "has_password"),
      false,
    )
    let (pub_exp, pub_exp_body) = @http.get("\{base}/api/public/tables/\{tok2}")
    assert_eq(pub_exp.code, 410)
    assert_eq(
      json_get_str(json_get_obj(@json.parse(pub_exp_body.text()), "error"), "code"),
      "SHARE_EXPIRED",
    )

    // 7i. Clear expires_at -> 200 without password, then disable -> 404 SHARE_NOT_FOUND
    let (unexp_resp, _) = @http.request(
      "\{base}/api/tables/\{proc_tid}/share",
      @http.Put,
      jhdr,
      "{\"expires_at\":null}",
    )
    assert_eq(unexp_resp.code, 200)
    let (pub_open, _) = @http.get("\{base}/api/public/tables/\{tok2}")
    assert_eq(pub_open.code, 200)

    let (dis_resp, _) = @http.request(
      "\{base}/api/tables/\{proc_tid}/share",
      @http.Put,
      jhdr,
      "{\"enabled\":false}",
    )
    assert_eq(dis_resp.code, 200)
    let (pub_dis, pub_dis_body) = @http.get("\{base}/api/public/tables/\{tok2}")
    assert_eq(pub_dis.code, 404)
    assert_eq(
      json_get_str(json_get_obj(@json.parse(pub_dis_body.text()), "error"), "code"),
      "SHARE_NOT_FOUND",
    )
  })
}

///|
fn is_valid_search_tone(tone : String) -> Bool {
  match tone {
    "success" | "danger" | "warning" | "info" | "muted" => true
    _ => false
  }
}

///|
fn assert_valid_search_entry(item : Json) -> Map[String, Json] raise {
  let obj = match item {
    Object(m) => m
    _ => abort("search entry must be an object")
  }
  let id = json_get_str(obj, "id")
  let title = json_get_str(obj, "title")
  let desc = json_get_str(obj, "desc")
  let activity = json_get_str(obj, "activity")
  assert_true(id != "")
  assert_true(title != "")
  assert_false(desc.contains("\n"))
  assert_false(desc.contains("\r"))
  assert_true(activity.length() >= 10)
  // Tags <= 3 and strictly valid tones
  match obj.get("tags") {
    Some(Array(tags)) => {
      assert_true(tags.length() <= 3)
      for tag in tags {
        match tag {
          Object(tm) => {
            assert_true(json_get_str(tm, "name") != "")
            assert_true(is_valid_search_tone(json_get_str(tm, "tone")))
          }
          _ => abort("tag must be object")
        }
      }
    }
    _ => abort("missing tags array")
  }
  // open.key == "home" and flat query values (string | number | boolean)
  let open_obj = match obj.get("open") {
    Some(Object(m)) => m
    _ => abort("missing open object")
  }
  assert_eq(json_get_str(open_obj, "key"), "home")
  let query_obj = match open_obj.get("query") {
    Some(Object(m)) => m
    _ => abort("missing open.query object")
  }
  for _, v in query_obj {
    match v {
      String(_) | Number(_) | True | False => ()
      _ => abort("open.query must contain only flat string|number|boolean values")
    }
  }
  obj
}

///|
async test "federated search (/api/unified-search): auth, visibility, workbooks/tables/records hits, i18n, pagination, and empty term" {
  let tmp = @fs.tmpdir(prefix="tables_search_")
  defer @fs.rmdir(tmp, recursive=true, allow_missing=true)

  @async.with_task_group(group => {
    // 1. Mock upstream auth server with strict Bearer verification
    let mock_dt = @http.Server(@socket.Addr::parse("127.0.0.1:0"))
    let dt_port = mock_dt.addr.port()
    group.spawn_bg(no_wait=true, () => {
      defer mock_dt.close()
      mock_dt.run_forever((req, body_reader, conn) => {
        let _ = body_reader.read_all()
        let auth_hdr = req.headers
          .get(@http.CaseInsensitiveString("Authorization"))
          .unwrap_or("")
        let headers : Map[@http.CaseInsensitiveString, String] = Map([])
        headers[@http.CaseInsensitiveString("Content-Type")] = "application/json"
        if req.path == "/api/users/info" {
          if auth_hdr == "Bearer dta_member_tok" {
            conn.send_response(200, "OK", extra_headers=headers)
            conn.write(
              "{\"ret\":1,\"msg\":\"success\",\"data\":{\"userid\":77,\"nickname\":\"王五\",\"email\":\"ww@example.com\",\"userimg\":\"\",\"identity\":[],\"department\":[2],\"profession\":\"Ops\",\"bot\":0,\"department_name\":\"运营\"}}",
            )
          } else {
            conn.send_response(200, "OK", extra_headers=headers)
            conn.write("{\"ret\":-1,\"msg\":\"invalid token\",\"data\":null}")
          }
        } else {
          conn.send_response(404, "Not Found")
        }
        conn.end_response()
      })
    })

    // 2. Real Tables server with dev_bypass_auth = false
    let app = @tables_server.AppState::init({
      db_path: "\{tmp}/search.db",
      static_dir: tmp,
      dootask_server: "http://127.0.0.1:\{dt_port}",
      admin_user_ids: [],
      skip_seed: false,
      dev_bypass_auth: false,
    })
    let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"))
    let base = "http://127.0.0.1:\{srv.addr.port()}"
    group.spawn_bg(no_wait=true, () => {
      defer app.close()
      defer srv.close()
      app.serve(srv)
    })

    // A. Unauthenticated & invalid Bearer token -> 401
    let (unauth_resp, _) = @http.get("\{base}/api/unified-search?term=采购")
    assert_eq(unauth_resp.code, 401)
    let (bad_resp, _) = @http.get(
      "\{base}/api/unified-search?term=采购",
      headers=bearer_headers("dta_invalid"),
    )
    assert_eq(bad_resp.code, 401)

    // B. Visibility guard unit check: userid <= 0 sees zero entries
    let store_check = @tables_server.Store::open("\{tmp}/search.db")
    defer store_check.close()
    let anon_ctx : @tables_server.UserContext = {
      userid: 0,
      nickname: "",
      userimg: "",
      is_admin: false,
      token: "",
    }
    let anon_res = @tables_server.execute_unified_search(
      store_check, anon_ctx, "采购", 10, 0, false,
    )
    assert_eq(json_get_arr(anon_res, "entries").length(), 0)
    match anon_res {
      Object(m) => {
        assert_eq(json_get_bool(m, "isPaginated"), false)
        assert_eq(m.get("cursor"), Some(Json::null()))
      }
      _ => abort("expected object")
    }

    // Add a record with member email & multiline text to verify clean plain-text desc and no email leak
    let hdr_zh = bearer_headers("dta_member_tok")
    hdr_zh[@http.CaseInsensitiveString("Accept-Language")] = "zh-CN,zh;q=0.9"
    let jhdr = json_bearer_headers("dta_member_tok")
    let (_, w_body) = @http.get("\{base}/api/workbooks", headers=hdr_zh)
    let wbs = json_get_arr(@json.parse(w_body.text()), "data")
    let proc_tid = match wbs[0] {
      Object(wm) =>
        match wm.get("tables") {
          Some(Array(ts)) =>
            match ts[0] {
              Object(tm) => json_get_str(tm, "id")
              _ => abort("missing table")
            }
          _ => abort("missing tables")
        }
      _ => abort("missing workbook")
    }
    let (mf_resp, _) = @http.post(
      "\{base}/api/tables/\{proc_tid}/fields",
      "{\"name\":\"跟进人\",\"type\":\"member\"}",
      headers=jhdr,
    )
    assert_eq(mf_resp.code, 201)
    let (cr_resp, _) = @http.post(
      "\{base}/api/tables/\{proc_tid}/records",
      "{\"cells\":{\"采购项目\":\"量子加密\\n核心网关\",\"供应商\":\"星云科技\",\"品类\":\"硬件设备\",\"单价\":30000,\"数量\":2,\"折扣\":0,\"审批状态\":\"待审批\",\"跟进人\":[{\"userid\":77,\"nickname\":\"王五\",\"email\":\"private-leak@corp.com\"}]}}",
      headers=jhdr,
    )
    assert_eq(cr_resp.code, 201)

    // C. Empty term returns empty array + isPaginated: false + cursor: null
    let (empty_resp, empty_body) = @http.get(
      "\{base}/api/unified-search?term=%20%20",
      headers=hdr_zh,
    )
    assert_eq(empty_resp.code, 200)
    let empty_json = @json.parse(empty_body.text())
    assert_eq(json_get_arr(empty_json, "entries").length(), 0)
    match empty_json {
      Object(m) => {
        assert_eq(json_get_bool(m, "isPaginated"), false)
        assert_eq(m.get("cursor"), Some(Json::null()))
      }
      _ => abort("expected search response object")
    }

    // D. Search hits workbooks, tables, and records (via term + fallback q + /apps/tables prefix)
    let (s_resp, s_body) = @http.get(
      "\{base}/api/unified-search?term=%E9%87%87%E8%B4%AD&limit=20",
      headers=hdr_zh,
    )
    assert_eq(s_resp.code, 200)
    let s_json = @json.parse(s_body.text())
    let s_entries = json_get_arr(s_json, "entries")
    assert_true(s_entries.length() >= 3)
    let mut saw_wb = false
    let mut saw_tbl = false
    let mut saw_rec = false
    for item in s_entries {
      let obj = assert_valid_search_entry(item)
      let id = json_get_str(obj, "id")
      let open_q = match obj.get("open") {
        Some(Object(om)) =>
          match om.get("query") {
            Some(Object(qm)) => qm
            _ => abort("missing open.query")
          }
        _ => abort("missing open")
      }
      if id.has_prefix("wb_") {
        saw_wb = true
        assert_true(json_get_str(open_q, "base_id") == id)
      } else if id.has_prefix("tbl_") {
        saw_tbl = true
        assert_true(json_get_str(open_q, "table_id") == id)
        assert_true(json_get_str(open_q, "base_id").has_prefix("wb_"))
      } else if id.has_prefix("rec_") {
        saw_rec = true
        assert_true(json_get_str(open_q, "record_id") == id)
        assert_true(json_get_str(open_q, "table_id").has_prefix("tbl_"))
        assert_true(json_get_str(open_q, "base_id").has_prefix("wb_"))
      }
    }
    assert_true(saw_wb)
    assert_true(saw_tbl)
    assert_true(saw_rec)

    // E. Record search on secondary field / formula value / member nickname (no email leak, newlines cleaned)
    let (r_resp, r_body) = @http.get(
      "\{base}/apps/tables/api/unified-search?q=%E9%87%8F%E5%AD%90%E5%8A%A0%E5%AF%86",
      headers=hdr_zh,
    )
    assert_eq(r_resp.code, 200)
    let r_text = r_body.text()
    assert_false(r_text.contains("private-leak@corp.com"))
    let r_entries = json_get_arr(@json.parse(r_text), "entries")
    assert_eq(r_entries.length(), 1)
    let r0 = assert_valid_search_entry(r_entries[0])
    assert_eq(json_get_str(r0, "title"), "量子加密 核心网关")
    assert_true(json_get_str(r0, "desc").contains("星云科技"))

    // Formula computed value search ("低于安全库存")
    let (f_resp, f_body) = @http.get(
      "\{base}/api/unified-search?term=%E4%BD%8E%E4%BA%8E%E5%AE%89%E5%85%A8%E5%BA%93%E5%AD%98",
      headers=hdr_zh,
    )
    assert_eq(f_resp.code, 200)
    let f_entries = json_get_arr(@json.parse(f_body.text()), "entries")
    assert_true(f_entries.length() >= 1)
    let _ = assert_valid_search_entry(f_entries[0])

    // F. English localization via Accept-Language: en-US
    let hdr_en = bearer_headers("dta_member_tok")
    hdr_en[@http.CaseInsensitiveString("Accept-Language")] = "en-US,en;q=0.9"
    let (en_resp, en_body) = @http.get(
      "\{base}/api/unified-search?term=%E9%87%87%E8%B4%AD&limit=10",
      headers=hdr_en,
    )
    assert_eq(en_resp.code, 200)
    assert_true(en_body.text().contains("\"Workbook\"") || en_body.text().contains("\"Table\""))

    // G. Pagination cursor & limit clamping
    let seen_ids : Map[String, Bool] = Map([])
    let mut cursor_str = "0"
    let mut pages = 0
    while true {
      let (pg_resp, pg_body) = @http.get(
        "\{base}/api/unified-search?term=%E9%87%87%E8%B4%AD&limit=2&cursor=\{cursor_str}",
        headers=hdr_zh,
      )
      assert_eq(pg_resp.code, 200)
      let pg_json = @json.parse(pg_body.text())
      let pg_entries = json_get_arr(pg_json, "entries")
      assert_true(pg_entries.length() <= 2)
      for item in pg_entries {
        let obj = assert_valid_search_entry(item)
        let id = json_get_str(obj, "id")
        assert_false(seen_ids.contains(id))
        seen_ids[id] = true
      }
      pages += 1
      let pg_map = match pg_json {
        Object(m) => m
        _ => abort("expected obj")
      }
      let is_pag = json_get_bool(pg_map, "isPaginated")
      if !is_pag {
        assert_eq(pg_map.get("cursor"), Some(Json::null()))
        break
      }
      cursor_str = json_get_str(pg_map, "cursor")
      assert_true(pages < 20)
    }
    assert_true(pages >= 2)
    assert_eq(seen_ids.length(), s_entries.length())
  })
}
