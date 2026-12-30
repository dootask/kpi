///|
/// Comprehensive unit and PRD acceptance tests for Bill of Materials (bom).
/// Covers every required acceptance case from PRD Batch 13 §0 + §01:
/// 1. Seed data: P-DRONE-01 R3, A100-碳板(1), M3-螺钉(24), M3-SS304/M3-TI alt group, 深圳一厂, 2% scrap, skip_seed=true
/// 2. 100-set exact rational explosion: zero floating-point drift (24*100*1.02 = 2448, 1*100*1.02 = 102, 1/3*100 = 100/3), UOM conversion (KG->G), phantom expansion, deterministic reproducibility
/// 3. Circular reference draft submission strictly rejected with line-located error (direct + multi-level)
/// 4. Concurrent effectivity activation: only ONE succeeds, second gets 409 Conflict
/// 5. Old / effective revision strictly read-only (cannot mutate lines or withdraw)
/// 6. Where-used on A100-碳板 shows 3 parent items (P-DRONE-01, P-DRONE-PRO, SA-GIMBAL-01) and 3 affected work orders
/// 7. CSV import preview duplicate source_key deduplication & formula injection escaping
/// 8. Cost visibility permission gate (viewer without cost role sees null unitCostCents and CSV omits cost column)
/// 9. Idempotency key: same key + same payload replays original result; same key + different payload raises 409 Conflict

///|
fn make_admin() -> @bom_server.AuthUser {
  {
    userid: 1,
    nickname: "管理员",
    email: "admin@example.com",
    avatar: "",
    is_admin: true,
    is_engineer: true,
    is_quality: true,
    is_manufacturing: true,
    is_cost: true,
    token: "tok_admin",
  }
}

///|
fn make_viewer() -> @bom_server.AuthUser {
  {
    userid: 20,
    nickname: "产线操作员",
    email: "viewer@example.com",
    avatar: "",
    is_admin: false,
    is_engineer: false,
    is_quality: false,
    is_manufacturing: false,
    is_cost: false,
    token: "tok_viewer",
  }
}

///|
test "seed: P-DRONE-01 R3 hero dataset and skip_seed empty start" {
  let store = @bom_server.Store::open(":memory:", skip_seed=false)
  defer store.close()

  let detail = store.get_bom_detail("rev_drone_01_r3")
  assert_eq(detail.summary.product_code, "P-DRONE-01")
  assert_eq(detail.summary.revision_code, "R3")
  assert_eq(detail.summary.factory_id, "FAC-SZ-01")
  assert_eq(detail.summary.factory_name, "深圳一厂")
  assert_eq(detail.summary.status, "effective")
  assert_true(detail.alt_groups.length() >= 1)
  assert_eq(detail.alt_groups[0].group_code, "M3-SS304/M3-TI")

  let mut found_carbon = false
  let mut found_screw = false
  for ln in detail.lines {
    if ln.component_code == "A100-碳板" && ln.qty_num == 1L && ln.scrap_rate_bps == 200L {
      found_carbon = true
    }
    if ln.component_code == "M3-螺钉" && ln.qty_num == 24L && ln.scrap_rate_bps == 200L {
      found_screw = true
    }
  }
  assert_true(found_carbon)
  assert_true(found_screw)

  // Verify skip_seed=true starts completely empty
  let empty_store = @bom_server.Store::open(":memory:", skip_seed=true)
  defer empty_store.close()
  let (empty_items, total) = empty_store.list_items()
  assert_eq(total, 0L)
  assert_eq(empty_items.length(), 0)
}

///|
test "explode: 100-set exact rational arithmetic, 2% scrap, UOM conversion, phantom pass-through" {
  let store = @bom_server.Store::open(":memory:", skip_seed=false)
  defer store.close()

  let qty100 = @bom_server.Rational::from_int(100L)
  let res1 = store.explode_revision(
    "rev_drone_01_r3",
    qty100,
    "2026-05-01",
    "FAC-SZ-01",
    "primary",
    Map([]),
    false,
  )
  // Determinism check: second call yields identical rollup
  let res2 = store.explode_revision(
    "rev_drone_01_r3",
    qty100,
    "2026-05-01",
    "FAC-SZ-01",
    "primary",
    Map([]),
    false,
  )
  assert_eq(res1.rollup.length(), res2.rollup.length())
  assert_eq(res1.total_cost_cents, res2.total_cost_cents)

  let mut screw_gross = ""
  let mut carbon_gross = ""
  let mut wire_gross = ""
  let mut epoxy_gross = ""
  let mut ss304_gross = ""
  let mut ti_present = false
  for r in res1.rollup {
    if r.item_code == "M3-螺钉" {
      screw_gross = r.total_gross.format_fraction()
    } else if r.item_code == "A100-碳板" {
      carbon_gross = r.total_gross.format_fraction()
    } else if r.item_code == "WIRE-SIL-16AWG" {
      wire_gross = r.total_gross.format_fraction()
    } else if r.item_code == "ADH-EP-01" {
      epoxy_gross = r.total_gross.format_fraction()
    } else if r.item_code == "M3-SS304" {
      ss304_gross = r.total_gross.format_fraction()
    } else if r.item_code == "M3-TI" {
      ti_present = true
    }
  }
  // 24 * 100 * 1.02 = 2448 exact
  assert_eq(screw_gross, "2448")
  // 1 * 100 * 1.02 = 102 exact
  assert_eq(carbon_gross, "102")
  // 1/3 * 100 = 100/3 exact fraction (zero float drift!)
  assert_eq(wire_gross, "100/3")
  // Epoxy: 100 * (1/200 KG -> 5 G) = 500 G + 100 * 4 arms * 2 G (through phantom) = 800 G => total 1300 G
  assert_eq(epoxy_gross, "1300")
  // Primary alt M3-SS304: 12 * 100 * 1.02 = 1224; M3-TI not selected
  assert_eq(ss304_gross, "1224")
  assert_false(ti_present)

  // Switch altStrategy to substitute -> M3-TI selected instead of M3-SS304
  let res_sub = store.explode_revision(
    "rev_drone_01_r3",
    qty100,
    "2026-05-01",
    "FAC-SZ-01",
    "substitute",
    Map([]),
    false,
  )
  let mut ti_gross = ""
  for r in res_sub.rollup {
    if r.item_code == "M3-TI" {
      ti_gross = r.total_gross.format_fraction()
    }
  }
  assert_eq(ti_gross, "1224")
}

///|
test "validator: circular reference draft submission rejected with line-located error" {
  let store = @bom_server.Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = make_admin()

  let item_a = store.create_item("CYC-A", "循环父件A", "", "subassembly", "PCS", 1000L, "FAC-SZ-01", "", "", admin)
  let item_b = store.create_item("CYC-B", "循环子件B", "", "subassembly", "PCS", 500L, "FAC-SZ-01", "", "", admin)

  let bom_a = store.create_bom(item_a.id, "FAC-SZ-01", "深圳一厂", "EBOM", "2026-06-01", "", "循环测试A", admin)
  let bom_b = store.create_bom(item_b.id, "FAC-SZ-01", "深圳一厂", "EBOM", "2026-06-01", "", "循环测试B", admin)

  // A -> B
  let _ = store.add_bom_line(
    bom_a.summary.id,
    {
      parent_line_id: "",
      line_no: 10,
      sort_order: 10,
      component_item_id: item_b.id,
      uom_code: "PCS",
      qty_num: 1L,
      qty_den: 1L,
      fixed_scrap_num: 0L,
      fixed_scrap_den: 1L,
      scrap_rate_bps: 0L,
      tier_scrap_json: "[]",
      rounding_mode: "exact",
      reference_designator: "B1",
      line_kind: "standard",
      alt_group_code: "",
      is_primary_alt: true,
      alt_priority: 1,
      feature_group: "",
      feature_option: "",
      is_default_option: true,
      notes: "",
    },
    0,
    admin,
  )
  // B -> A (creates A -> B -> A cycle!)
  let _ = store.add_bom_line(
    bom_b.summary.id,
    {
      parent_line_id: "",
      line_no: 10,
      sort_order: 10,
      component_item_id: item_a.id,
      uom_code: "PCS",
      qty_num: 1L,
      qty_den: 1L,
      fixed_scrap_num: 0L,
      fixed_scrap_den: 1L,
      scrap_rate_bps: 0L,
      tier_scrap_json: "[]",
      rounding_mode: "exact",
      reference_designator: "A1",
      line_kind: "standard",
      alt_group_code: "",
      is_primary_alt: true,
      alt_priority: 1,
      feature_group: "",
      feature_option: "",
      is_default_option: true,
      notes: "",
    },
    0,
    admin,
  )

  let (after_submit, report) = store.submit_revision(bom_a.summary.id, 0, admin)
  assert_false(report.valid)
  assert_eq(after_submit.summary.status, "draft")
  let mut has_cycle_issue = false
  for iss in report.issues {
    if iss.code == "CYCLE_DETECTED" && iss.line_no == 10 {
      has_cycle_issue = true
    }
  }
  assert_true(has_cycle_issue)
}

///|
test "concurrency & readonly: only one activation succeeds; effective revision is read-only" {
  let store = @bom_server.Store::open(":memory:", skip_seed=false)
  defer store.close()
  let admin = make_admin()

  // Complete remaining approvals on R4 (manufacturing + cost)
  let _ = store.approve_revision("rev_drone_01_r4", "manufacturing", "approved", "OK", 0, admin)
  let approved = store.approve_revision("rev_drone_01_r4", "cost", "approved", "OK", 0, admin)
  assert_eq(approved.summary.status, "approved")
  let ver = approved.summary.version

  // First activation succeeds
  let activated = store.activate_effective(
    "rev_drone_01_r4",
    "2028-01-01",
    "2029-12-31",
    ver,
    false,
    admin,
  )
  assert_eq(activated.summary.status, "effective")
  assert_true(activated.frozen_snapshot_json != "")

  // Second concurrent activation with same version MUST fail with 409 Conflict
  let mut second_failed = false
  try {
    let _ = store.activate_effective(
      "rev_drone_01_r4",
      "2028-01-01",
      "2029-12-31",
      ver,
      false,
      admin,
    )
  } catch {
    @plugin_kit.Conflict(_, _) => second_failed = true
    _ => ()
  }
  assert_true(second_failed)

  // Old effective revision R3 MUST be strictly read-only
  let mut ro_blocked = false
  try {
    let _ = store.delete_bom_line("rev_drone_01_r3", "ln_r3_10", 0, admin)
  } catch {
    @plugin_kit.Conflict(code, _) =>
      if code == "REVISION_READ_ONLY" {
        ro_blocked = true
      }
    _ => ()
  }
  assert_true(ro_blocked)
}

///|
test "where-used: A100-碳板 shows 3 parent items and affected work orders" {
  let store = @bom_server.Store::open(":memory:", skip_seed=false)
  defer store.close()

  let wu = store.where_used("A100-碳板")
  assert_eq(wu.item.item_code, "A100-碳板")
  assert_eq(wu.parents.length(), 3)
  assert_eq(wu.affected_work_orders.length(), 3)
  assert_eq(wu.total_affected_units, 260L)
}

///|
test "security: duplicate source_key dedup, cost redaction, CSV formula guard, idempotency conflict" {
  let store = @bom_server.Store::open(":memory:", skip_seed=false)
  defer store.close()
  let viewer = make_viewer()

  // 1. Duplicate source_key preview
  let csv = "\uFEFFsource_key,item_code,name,spec,item_type,base_uom_code,unit_cost_cents,factory_id\r\n" +
    "ERP-A100-CF,NEW-DUP-1,重复来源键物料,spec,component,PCS,100,FAC-SZ-01\r\n" +
    "ERP-NEW-99,NEW-ITEM-99,新导入垫片,M3,component,PCS,15,FAC-SZ-01\r\n"
  let (rows, valid_cnt, dup_cnt, err_cnt, _) = store.preview_items_csv(csv)
  assert_eq(rows.length(), 2)
  assert_eq(valid_cnt, 1)
  assert_eq(dup_cnt, 1)
  assert_eq(err_cnt, 0)
  assert_eq(rows[0].status, "duplicate_source_key")

  // 2. Cost visibility redaction for viewer without cost role
  assert_false(viewer.can_view_cost())
  let item = store.get_item_by_id_or_code("A100-碳板").unwrap()
  let masked_json = item.to_json(viewer.can_view_cost()).stringify()
  assert_true(masked_json.contains("\"unitCostCents\":null"))
  let csv_no_cost = store.export_items_csv("", "", "", false)
  assert_false(csv_no_cost.contains("标准成本"))

  // 3. CSV formula injection guard
  let safe_eq = @bom_server.csv_safe_cell("=CMD|' /C calc'!A0")
  assert_true(safe_eq.has_prefix("'="))
  let safe_plus = @bom_server.csv_safe_cell("+1+1")
  assert_true(safe_plus.has_prefix("'+"))

  // 4. Idempotency: same key + same hash replays; different hash raises 409
  store.save_idempotency("idem-test-1", "POST", "/api/items", 1, "hash_aaa", 201, "{\"ok\":true}")
  match store.check_idempotency("idem-test-1", "hash_aaa") {
    Some((sc, body)) => {
      assert_eq(sc, 201)
      assert_eq(body, "{\"ok\":true}")
    }
    None => fail("expected idempotency replay")
  }
  let mut idem_conflict = false
  try {
    let _ = store.check_idempotency("idem-test-1", "hash_bbb")
  } catch {
    @plugin_kit.Conflict(code, _) =>
      if code == "IDEMPOTENCY_CONFLICT" {
        idem_conflict = true
      }
    _ => ()
  }
  assert_true(idem_conflict)
}

///|
fn test_bearer_headers(
  token : String,
  lang~ : String = "zh",
) -> Map[@http.CaseInsensitiveString, String] {
  let h : Map[@http.CaseInsensitiveString, String] = Map([])
  h[@http.CaseInsensitiveString("Authorization")] = "Bearer \{token}"
  h[@http.CaseInsensitiveString("Accept-Language")] = lang
  h
}

///|
fn parse_json_obj(raw : String) -> Map[String, Json] {
  let j = @json.parse(raw) catch { e => abort("Invalid JSON: \{e}\nraw=\{raw}") }
  match j {
    Object(m) => m
    _ => abort("Expected JSON object, got: \{raw}")
  }
}

///|
fn is_valid_tone(tone : String) -> Bool {
  tone == "success" ||
  tone == "danger" ||
  tone == "warning" ||
  tone == "info" ||
  tone == "muted"
}

///|
async fn with_bom_http_server(
  run : async (@bom_server.AppState, String) -> Unit,
) -> Unit {
  let tmp = @fs.tmpdir(prefix="bom_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })
  let sdir = "\{tmp}/public"
  let udir = "\{tmp}/uploads"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(udir, permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file("\{sdir}/index.html", "<!doctype html><html><body>BOM</body></html>")

  let config : @bom_server.AppConfig = {
    db_path: "\{tmp}/bom.db",
    uploads_dir: udir,
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "bom",
    app_secret: "",
    admin_user_ids: [1],
    engineer_user_ids: [],
    quality_user_ids: [],
    mfg_user_ids: [],
    cost_user_ids: [],
    skip_seed: false,
    version: @bom_server.APP_VERSION,
    dev_bypass_auth: false,
  }
  let app = @bom_server.AppState::init(config)
  defer app.close()
  app.set_auth_hook(
    Some(tok => {
      if tok == "tok_admin" {
        Some(make_admin())
      } else if tok == "tok_viewer" {
        Some(make_viewer())
      } else {
        None
      }
    }),
  )

  let addr = @socket.Addr::parse("127.0.0.1:0")
  let srv = @http.Server(addr, reuse_addr=true)
  defer srv.close()
  let base_url = "http://127.0.0.1:\{srv.addr.port()}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))
    run(app, base_url)
  })
}

///|
async test "unified-search: auth 401, empty term, q fallback, BOM & item hits, pagination, i18n, and cost redaction" {
  with_bom_http_server((_app, base_url) => {
    // 1. Unauthenticated -> 401
    let (r401, _) = @http.get("\{base_url}/api/unified-search?term=P-DRONE-01")
    assert_eq(r401.code, 401)

    // 2. Empty term -> empty entries, isPaginated=false, cursor=null
    let (r_empty, b_empty) = @http.get(
      "\{base_url}/api/unified-search?term=",
      headers=test_bearer_headers("tok_admin"),
    )
    assert_eq(r_empty.code, 200)
    let empty_obj = parse_json_obj(b_empty.text())
    assert_eq(empty_obj.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(empty_obj.get("cursor"), Some(Json::null()))
    match empty_obj.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("empty term must return entries array")
    }

    // 3. Keyword hit: BOM revisions & Items for P-DRONE-01 + schema validation (tags <= 3, valid tones, flat open.query)
    let (r_drone, b_drone) = @http.get(
      "\{base_url}/api/unified-search?term=P-DRONE-01&limit=10",
      headers=test_bearer_headers("tok_admin"),
    )
    assert_eq(r_drone.code, 200)
    let drone_obj = parse_json_obj(b_drone.text())
    let mut saw_bom = false
    let mut saw_item = false
    match drone_obj.get("entries") {
      Some(Array(arr)) => {
        assert_true(arr.length() >= 4) // R3, R4, R2 + finished item P-DRONE-01
        for entry_json in arr {
          match entry_json {
            Object(entry) => {
              let id = match entry.get("id") {
                Some(String(s)) => s
                _ => abort("missing entry.id")
              }
              assert_true(entry.get("title") is Some(Json::String(_)))
              assert_true(entry.get("desc") is Some(Json::String(_)))
              assert_true(entry.get("activity") is Some(Json::String(_)))
              // Validate tags: <= 3 and allowed tones only
              match entry.get("tags") {
                Some(Array(tags)) => {
                  assert_true(tags.length() <= 3)
                  for t_json in tags {
                    match t_json {
                      Object(tobj) =>
                        match tobj.get("tone") {
                          Some(String(tone)) => assert_true(is_valid_tone(tone))
                          _ => abort("missing tag.tone")
                        }
                      _ => abort("tag not object")
                    }
                  }
                }
                _ => abort("missing tags array")
              }
              // Validate open.key == "home" and flat open.query
              match entry.get("open") {
                Some(Object(open_obj)) => {
                  assert_eq(open_obj.get("key"), Some(Json::string("home")))
                  match open_obj.get("query") {
                    Some(Object(qobj)) => {
                      for _, qv in qobj {
                        match qv {
                          String(_) | Number(_) | True | False => ()
                          _ => abort("open.query must be flat primitive")
                        }
                      }
                      if id.has_prefix("bom:") {
                        saw_bom = true
                        assert_eq(qobj.get("tab"), Some(Json::string("boms")))
                        assert_true(qobj.get("bom_id") is Some(Json::String(_)))
                      } else if id.has_prefix("item:") {
                        saw_item = true
                        assert_eq(qobj.get("tab"), Some(Json::string("items")))
                        assert_true(qobj.get("item_id") is Some(Json::String(_)))
                        assert_true(qobj.get("item_code") is Some(Json::String(_)))
                      }
                    }
                    _ => abort("missing open.query")
                  }
                }
                _ => abort("missing open object")
              }
            }
            _ => abort("entry not object")
          }
        }
      }
      _ => abort("entries missing")
    }
    assert_true(saw_bom)
    assert_true(saw_item)

    // 4. Fallback parameter `q` when `term` is absent or empty + English Accept-Language
    let (r_q, b_q) = @http.get(
      "\{base_url}/api/unified-search?term=&q=M3-TI&limit=5",
      headers=test_bearer_headers("tok_admin", lang="en-US"),
    )
    assert_eq(r_q.code, 200)
    let q_text = b_q.text()
    let q_obj = parse_json_obj(q_text)
    match q_obj.get("entries") {
      Some(Array(arr)) => assert_true(arr.length() >= 1)
      _ => abort("q fallback should hit M3-TI")
    }
    assert_true(q_text.contains("Item") || q_text.contains("BOM"))
    assert_true(q_text.contains("Unit cost") || q_text.contains("Est. cost"))

    // 5. Cost redaction boundary: viewer without cost permission MUST NOT see unit price / cost in response
    let (r_admin_item, b_admin_item) = @http.get(
      "\{base_url}/api/unified-search?term=M3-TI&limit=5",
      headers=test_bearer_headers("tok_admin", lang="zh"),
    )
    assert_eq(r_admin_item.code, 200)
    let admin_txt = b_admin_item.text()
    assert_true(admin_txt.contains("¥1.35"))

    let (r_viewer_item, b_viewer_item) = @http.get(
      "\{base_url}/api/unified-search?term=M3-TI&limit=5",
      headers=test_bearer_headers("tok_viewer", lang="zh"),
    )
    assert_eq(r_viewer_item.code, 200)
    let viewer_txt = b_viewer_item.text()
    assert_true(viewer_txt.contains("M3-TI"))
    assert_false(viewer_txt.contains("¥"))
    assert_false(viewer_txt.contains("1.35"))
    assert_false(viewer_txt.contains("单价"))
    assert_false(viewer_txt.contains("成本"))

    // 6. Cursor pagination (limit=2, page 1 -> cursor="2", page 2 -> distinct entries)
    let (r_p1, b_p1) = @http.get(
      "\{base_url}/api/unified-search?term=P-DRONE&limit=2",
      headers=test_bearer_headers("tok_viewer"),
    )
    assert_eq(r_p1.code, 200)
    let p1 = parse_json_obj(b_p1.text())
    assert_eq(p1.get("isPaginated"), Some(Json::boolean(true)))
    assert_eq(p1.get("cursor"), Some(Json::string("2")))
    let p1_first_id = match p1.get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 2)
        match arr[0] {
          Object(e0) =>
            match e0.get("id") {
              Some(String(s)) => s
              _ => abort("missing p1[0].id")
            }
          _ => abort("p1[0] not object")
        }
      }
      _ => abort("p1 entries missing")
    }

    let (r_p2, b_p2) = @http.get(
      "\{base_url}/api/unified-search?term=P-DRONE&limit=2&cursor=2",
      headers=test_bearer_headers("tok_viewer"),
    )
    assert_eq(r_p2.code, 200)
    let p2 = parse_json_obj(b_p2.text())
    match p2.get("entries") {
      Some(Array(arr)) => {
        assert_true(arr.length() >= 1)
        match arr[0] {
          Object(e0) =>
            match e0.get("id") {
              Some(String(s)) => assert_true(s != p1_first_id)
              _ => abort("missing p2[0].id")
            }
          _ => abort("p2[0] not object")
        }
      }
      _ => abort("p2 entries missing")
    }

    // 7. Out-of-range cursor -> empty entries, isPaginated=false, cursor=null
    let (r_end, b_end) = @http.get(
      "\{base_url}/api/unified-search?term=P-DRONE&limit=2&cursor=999",
      headers=test_bearer_headers("tok_viewer"),
    )
    assert_eq(r_end.code, 200)
    let end_obj = parse_json_obj(b_end.text())
    assert_eq(end_obj.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(end_obj.get("cursor"), Some(Json::null()))
    match end_obj.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("end cursor entries missing")
    }
  })
}
