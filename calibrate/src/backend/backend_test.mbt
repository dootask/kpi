///|
/// Comprehensive unit & PRD acceptance tests for Calibration Control (calibrate).
/// Covers every required acceptance case in PRD Batch 13 §0 + §05:
/// 1. Seed data: CAL-SZ-0142 (0–150 mm, 0.01 mm, 周工, CERT-2026-0418, +0.01/+0.02/+0.01, pass, 2027-04-18) & skip_seed=true
/// 2. 30-day due reminder generation & paused plan exclusion
/// 3. OOT +0.08 mm -> immediate quarantine, blocks new usage logs, auto-generates impact assessment over usage window since last passing calibration; temp release allows bounded use
/// 4. Duplicate certificate number rejected (409) & reversed validity dates rejected
/// 5. Concurrent review: only ONE quality lead succeeds, second gets 409; non-quality user gets 403
/// 6. QR label scan projection exposes ONLY authorized fields (zero cost/lab/audit leakage) + pagination-safe HTML
/// 7. Retire & restore with audit trail + append-only impact assessment conclusions
/// 8. Exact fixed-point unit conversion (mm -> um) & rounding modes (half_up / half_even)
/// 9. UTF-8 BOM CSV import leading-zero preservation (00142), duplicate source_key rejection, formula-injection escaping
/// 10. Idempotency key replay & 409 mismatch + overdue/annual audit report

///|
fn make_quality_lead(uid : Int32, name : String) -> @calibrate_server.AuthUser {
  {
    userid: uid,
    nickname: name,
    email: "\{name}@example.com",
    avatar: "",
    is_admin: false,
    is_quality: true,
    is_engineer: true,
    is_operator: true,
    token: "tok_q_\{uid}",
  }
}

///|
fn make_engineer() -> @calibrate_server.AuthUser {
  {
    userid: 101,
    nickname: "周工",
    email: "zhou@example.com",
    avatar: "",
    is_admin: false,
    is_quality: false,
    is_engineer: true,
    is_operator: true,
    token: "tok_eng",
  }
}

///|
fn make_operator() -> @calibrate_server.AuthUser {
  {
    userid: 201,
    nickname: "产线操作员",
    email: "op@example.com",
    avatar: "",
    is_admin: false,
    is_quality: false,
    is_engineer: false,
    is_operator: true,
    token: "tok_op",
  }
}

///|
test "seed: CAL-SZ-0142 hero caliper and skip_seed empty start" {
  let store = @calibrate_server.Store::open(":memory:", skip_seed=false)
  defer store.close()

  let inst = store.get_instrument("CAL-SZ-0142", as_of_ymd="2026-12-29")
  assert_eq(inst.code, "CAL-SZ-0142")
  assert_eq(inst.owner_name, "周工")
  assert_eq(inst.range_display, "0–150 mm")
  assert_eq(inst.resolution, "0.01")
  assert_eq(inst.status, "calibrated")
  assert_eq(inst.next_due_date, "2027-04-18")
  assert_eq(inst.latest_cert_no, "CERT-2026-0418")

  let jobs = store.list_calibration_jobs(instrument_id=inst.id)
  assert_eq(jobs.length(), 1)
  assert_eq(jobs[0].conclusion, "pass")
  assert_eq(jobs[0].points.length(), 3)
  assert_eq(jobs[0].points[0].error_value, "+0.01")
  assert_eq(jobs[0].points[1].error_value, "+0.02")
  assert_eq(jobs[0].points[2].error_value, "+0.01")

  // Empty DB startup when skip_seed=true
  let empty = @calibrate_server.Store::open(":memory:", skip_seed=true)
  defer empty.close()
  let (list, total) = empty.list_instruments()
  assert_eq(total, 0L)
  assert_eq(list.length(), 0)
}

///|
test "reminders: generates 30-day due alert before 2027-04-18 and skips paused plans" {
  let store = @calibrate_server.Store::open(":memory:", skip_seed=false)
  defer store.close()

  // 29 days before 2027-04-18 -> 2027-03-20
  let rems = store.scan_reminders(as_of_ymd="2027-03-20")
  let mut found_0142_30d = false
  let mut found_paused_0032 = false
  for r in rems {
    if r.instrument_code == "CAL-SZ-0142" && r.stage == "30d" {
      found_0142_30d = true
    }
    if r.instrument_code == "CAL-DG-0032" {
      found_paused_0032 = true
    }
  }
  assert_true(found_0142_30d)
  assert_true(!found_paused_0032)

  let inst = store.get_instrument("CAL-SZ-0142", as_of_ymd="2027-03-20")
  assert_eq(inst.status, "due_soon")
}

///|
test "oot +0.08mm: auto-quarantines, blocks new usage logs, generates impact assessment, supports bounded temp release" {
  let store = @calibrate_server.Store::open(":memory:", skip_seed=false)
  defer store.close()
  let eng = make_engineer()
  let ql = make_quality_lead(103, "林敏")
  let op = make_operator()

  // Log a valid usage first on CAL-SZ-0142 so window since 2026-04-18 has usage logs
  let u1 = store.usage_check_and_log(
    "CAL-SZ-0142",
    "WO-2026-9901",
    "P-DRONE-01",
    "LOT-261229",
    "深圳一厂",
    "正常首检",
    op,
    as_of_ymd="2026-12-29",
  )
  assert_eq(u1.check_result, "allowed")

  // Create job, send out, submit +0.08 mm out-of-tolerance reading
  let job = store.create_calibration_job(
    "CAL-SZ-0142",
    "external",
    "华南计量院",
    "王工",
    "2027-01-05",
    35000L,
    "常规复检",
    eng,
  )
  let sent = store.send_calibration_job(
    job.id,
    "华南计量院",
    "王工",
    "2027-01-05",
    None,
    "",
    job.version,
    eng,
  )
  assert_eq(sent.status, "sent_out")

  let pts : Array[@calibrate_server.PointInput] = [
    {
      label: "100mm 点",
      unit: "mm",
      standard_value: "100.00",
      measured_value: "100.08",
      tolerance_limit: "0.03",
      conversion_unit: "um",
      conversion_factor: "1000",
      rounding_mode: "half_up",
      uncertainty: "0.01 mm",
    },
  ]
  let (recorded, ia_opt) = store.submit_calibration_results(
    sent.id,
    "CERT-2026-OOT-01",
    "2026-12-29",
    "2027-12-29",
    "U = 0.01 mm (k=2)",
    "pass", // Even if user tries pass, +0.08 > 0.03 forces fail!
    pts,
    sent.version,
    eng,
  )
  assert_eq(recorded.conclusion, "fail")
  assert_eq(recorded.points[0].error_value, "+0.08")
  assert_eq(recorded.points[0].converted_error, "+80.00")
  assert_true(!recorded.points[0].in_tolerance)

  // Impact assessment auto-generated covering usage logs since 2026-04-18
  assert_true(ia_opt is Some(_))
  let ia = ia_opt.unwrap()
  assert_true(ia.affected_usage_count >= 3) // 2 seed usages + u1
  assert_true(ia.affected_work_orders_json.contains("WO-2026-9901"))

  // Append-only conclusion does not overwrite initial finding
  let ia2 = store.append_impact_conclusion(ia.id, "已隔离 WO-2026-9901 全批待复测", "复测中", eng)
  let ia3 = store.approve_impact_assessment(ia2.id, "质量确认复测闭环", ql)
  assert_eq(ia3.status, "approved")
  assert_true(ia3.conclusions_json.contains("已隔离 WO-2026-9901"))
  assert_true(ia3.conclusions_json.contains("质量确认复测闭环"))

  // New usage log MUST be blocked on quarantined instrument!
  let mut blocked = false
  try {
    let _ = store.usage_check_and_log(
      "CAL-SZ-0142",
      "WO-2026-9902",
      "P-DRONE-01",
      "LOT-261230",
      "深圳一厂",
      "尝试违规使用",
      op,
      as_of_ymd="2026-12-29",
    )
  } catch {
    @plugin_kit.Conflict(code, _) => {
      assert_eq(code, "INSTRUMENT_USAGE_BLOCKED")
      blocked = true
    }
    _ => ()
  }
  assert_true(blocked)

  // Quality lead grants temporary release with earlier expiry (2027-01-05 < 2027-04-18)
  let released = store.grant_temp_release(
    "CAL-SZ-0142",
    "2027-01-05",
    "仅限 0–50mm 非关键工位",
    "0–50mm 段误差正常，应急放行",
    ql,
    as_of_ymd="2026-12-29",
  )
  assert_eq(released.temp_release_until, "2027-01-05")

  // Usage check now allowed under temporary release
  let u2 = store.usage_check_and_log(
    "CAL-SZ-0142",
    "WO-2026-9903",
    "P-DRONE-01",
    "LOT-261230",
    "深圳一厂",
    "临时放行使用",
    op,
    as_of_ymd="2026-12-29",
  )
  assert_eq(u2.check_result, "allowed_temp_release")
  assert_true(u2.temp_release_used)
}

///|
test "certificate invariants: duplicate cert_no rejected (409) & reversed dates rejected" {
  let store = @calibrate_server.Store::open(":memory:", skip_seed=false)
  defer store.close()
  let eng = make_engineer()

  let job = store.create_calibration_job("CAL-SZ-0188", "external", "华南计量院", "", "2027-01-10", 0L, "", eng)
  let pts : Array[@calibrate_server.PointInput] = [
    {
      label: "10mm",
      unit: "mm",
      standard_value: "10.000",
      measured_value: "10.001",
      tolerance_limit: "0.004",
      conversion_unit: "um",
      conversion_factor: "1000",
      rounding_mode: "half_even",
      uncertainty: "0.002 mm",
    },
  ]

  // 1. Reversed validity date (validUntil < calibrationDate) rejected
  let mut reversed_rejected = false
  try {
    let _ = store.submit_calibration_results(
      job.id,
      "CERT-2026-REV-1",
      "2026-12-29",
      "2026-12-20",
      "U=0.002mm",
      "pass",
      pts,
      job.version,
      eng,
    )
  } catch {
    @plugin_kit.BadRequest(code, _) => {
      assert_eq(code, "INVALID_VALIDITY_RANGE")
      reversed_rejected = true
    }
    _ => ()
  }
  assert_true(reversed_rejected)

  // 2. Duplicate certificate number (CERT-2026-0418 already exists on CAL-SZ-0142) rejected
  let mut dup_rejected = false
  try {
    let _ = store.submit_calibration_results(
      job.id,
      "CERT-2026-0418",
      "2026-12-29",
      "2027-12-29",
      "U=0.002mm",
      "pass",
      pts,
      job.version,
      eng,
    )
  } catch {
    @plugin_kit.Conflict(code, _) => {
      assert_eq(code, "DUPLICATE_CERTIFICATE_NO")
      dup_rejected = true
    }
    _ => ()
  }
  assert_true(dup_rejected)
}

///|
test "concurrent review: only ONE quality lead succeeds, second gets 409, non-quality gets 403" {
  let store = @calibrate_server.Store::open(":memory:", skip_seed=false)
  defer store.close()
  let ql1 = make_quality_lead(103, "林敏")
  let ql2 = make_quality_lead(108, "张质量")
  let eng = make_engineer()

  // Seeded awaiting_review job: job_sz_0233_rev (version = 2)
  let job = store.get_calibration_job("job_sz_0233_rev")
  assert_eq(job.status, "awaiting_review")

  // Engineer without quality role gets 403 Forbidden
  let mut non_ql_forbidden = false
  try {
    let _ = store.review_calibration_job(job.id, "approve_pass", "越权审核", job.version, eng)
  } catch {
    @plugin_kit.Forbidden(_) => non_ql_forbidden = true
    _ => ()
  }
  assert_true(non_ql_forbidden)

  // First quality lead succeeds
  let (reviewed1, _) = store.review_calibration_job(job.id, "approve_pass", "首位签核通过", job.version, ql1)
  assert_eq(reviewed1.status, "approved_pass")
  assert_eq(reviewed1.reviewed_by_name, "林敏")

  // Second quality lead with stale version fails with 409 Conflict
  let mut second_failed = false
  try {
    let _ = store.review_calibration_job(job.id, "approve_pass", "重复签核", job.version, ql2)
  } catch {
    @plugin_kit.Conflict(_, _) => second_failed = true
    _ => ()
  }
  assert_true(second_failed)
}

///|
test "label scan isolation: exposes ONLY authorized fields and print HTML is pagination-safe" {
  let store = @calibrate_server.Store::open(":memory:", skip_seed=false)
  defer store.close()

  let scan = store.get_label_scan_projection("CAL-SZ-0142", as_of_ymd="2026-12-29")
  let txt = scan.stringify()
  assert_true(txt.contains("CAL-SZ-0142"))
  assert_true(txt.contains("2027-04-18"))
  assert_true(txt.contains("calibrated"))
  // Must NOT leak sensitive/internal fields
  assert_true(!txt.contains("costCents"))
  assert_true(!txt.contains("labContact"))
  assert_true(!txt.contains("38000"))
  assert_true(!txt.contains("WO-2026"))

  let (_, html) = store.get_label_print("CAL-SZ-0142")
  assert_true(html.contains("break-inside:avoid"))
  assert_true(html.contains("CAL-SZ-0142"))
}

///|
test "retire/restore, CSV leading-zero preservation, formula-injection guard, idempotency, overdue report" {
  let store = @calibrate_server.Store::open(":memory:", skip_seed=false)
  defer store.close()
  let eng = make_engineer()

  // 1. Retire & restore
  let retired = store.retire_or_restore_instrument("CAL-SZ-0142", "retire", "产线调整暂退库", 0, eng)
  assert_eq(retired.status, "retired")
  let restored = store.retire_or_restore_instrument("CAL-SZ-0142", "restore", "新项目复产重新启用", 0, eng)
  assert_eq(restored.status, "due_soon")

  // 2. CSV UTF-8 BOM import preview: leading zeros preserved (00142), duplicate code & source_key rejected
  let csv = "\u{FEFF}code,name,instrument_type,range_display,unit,resolution,accuracy_class,tolerance_plus,department,location,owner_name,cycle_days,next_due_date,source_key\r\n00142,精密塞规,gauge_block,0–10 mm,mm,0.001,0级,0.002,精密机加部,深圳一厂,周工,365,2027-06-30,IMP-001\r\nCAL-SZ-0142,重复编号卡尺,caliper,0–150 mm,mm,0.01,1级,0.03,精密机加部,深圳一厂,周工,365,2027-06-30,IMP-002\r\n=CMD(1),公式注入测试,caliper,0–150 mm,mm,0.01,1级,0.03,精密机加部,深圳一厂,周工,365,2027-06-30,IMP-001\r\n"
  let (preview, err_csv) = store.preview_csv_import(csv)
  assert_true(preview.stringify().contains("\"code\":\"00142\""))
  assert_true(preview.stringify().contains("\"validCount\":1"))
  assert_true(preview.stringify().contains("\"errorCount\":2"))
  // Formula injection neutralized with leading single quote
  assert_true(err_csv.contains("'=CMD(1)"))

  let committed = store.commit_csv_import(csv, eng)
  assert_true(committed.stringify().contains("\"importedCount\":1"))
  let imported = store.get_instrument("00142")
  assert_eq(imported.code, "00142")

  // 3. Idempotency replay & 409 mismatch
  store.save_idempotency("idem-cal-1", "POST", "/api/instruments", 101, "hash-A", 201, "{\"ok\":true}")
  let replay = store.check_idempotency("idem-cal-1", "hash-A")
  assert_true(replay is Some((201, "{\"ok\":true}")))
  let mut idem_conflict = false
  try {
    let _ = store.check_idempotency("idem-cal-1", "hash-B")
  } catch {
    @plugin_kit.Conflict(code, _) => {
      assert_eq(code, "IDEMPOTENCY_CONFLICT")
      idem_conflict = true
    }
    _ => ()
  }
  assert_true(idem_conflict)

  // 4. Overdue & annual audit report
  let (rep, rep_csv) = store.get_overdue_report(as_of_ymd="2026-12-29", year_filter="2026")
  let rep_str = rep.stringify()
  assert_true(rep_str.contains("CAL-DG-0091"))
  assert_true(rep_str.contains("ootRatePercent"))
  assert_true(rep_csv.has_prefix("\u{FEFF}# Calibration Annual Audit"))
}

///|
fn bearer_headers(
  token : String,
  lang~ : String = "zh-CN",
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
fn assert_valid_search_entry(entry : Json) -> Unit raise {
  match entry {
    Object(m) => {
      match m.get("id") {
        Some(String(s)) => assert_true(s != "")
        _ => abort("missing entry id")
      }
      match m.get("title") {
        Some(String(s)) => assert_true(s != "")
        _ => abort("missing entry title")
      }
      match m.get("tags") {
        Some(Array(tags)) => {
          assert_true(tags.length() <= 3)
          for t in tags {
            match t {
              Object(tm) => {
                match tm.get("name") {
                  Some(String(n)) => assert_true(n != "")
                  _ => abort("missing tag name")
                }
                match tm.get("tone") {
                  Some(String(tone)) =>
                    assert_true(
                      tone == "success" ||
                      tone == "danger" ||
                      tone == "warning" ||
                      tone == "info" ||
                      tone == "muted",
                    )
                  _ => abort("missing tag tone")
                }
              }
              _ => abort("tag must be object")
            }
          }
        }
        _ => abort("missing tags array")
      }
      match m.get("open") {
        Some(Object(om)) => {
          assert_eq(om.get("key"), Some(Json::string("home")))
          match om.get("query") {
            Some(Object(qm)) =>
              for _, v in qm {
                match v {
                  String(_) | Number(_, ..) | True | False => ()
                  _ => abort("open.query must contain flat scalar values only")
                }
              }
            _ => abort("missing open.query object")
          }
        }
        _ => abort("missing open object")
      }
    }
    _ => abort("entry must be JSON object")
  }
}

///|
async fn with_calibrate_test_server(
  run : async (@calibrate_server.AppState, String) -> Unit,
) -> Unit {
  let tmp = @fs.tmpdir(prefix="calibrate_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })

  let sdir = "\{tmp}/public"
  let udir = "\{tmp}/uploads"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(udir, permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file("\{sdir}/index.html", "<!doctype html><html><body>Calibrate</body></html>")

  let config : @calibrate_server.AppConfig = {
    db_path: "\{tmp}/calibrate.db",
    uploads_dir: udir,
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "calibrate",
    app_secret: "",
    admin_user_ids: [1],
    quality_user_ids: [103],
    engineer_user_ids: [101],
    operator_user_ids: [201],
    skip_seed: false,
    version: @calibrate_server.APP_VERSION,
    dev_bypass_auth: false,
  }
  let app = @calibrate_server.AppState::init(config)
  defer app.close()
  app.set_auth_hook(
    Some(tok => {
      if tok == "tok_eng" {
        Some(make_engineer())
      } else if tok == "tok_op" {
        Some(make_operator())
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
async test "federated unified-search: auth 401, empty term, multi-entity hits, q fallback, i18n, pagination & no commercial leak" {
  with_calibrate_test_server((_app, base_url) => {
    // 1. Unauthenticated -> 401
    let (r401, _) = @http.get("\{base_url}/api/unified-search?term=CAL-SZ-0142")
    assert_eq(r401.code, 401)
    let (r401_bad, _) = @http.get(
      "\{base_url}/api/unified-search?term=CAL-SZ-0142",
      headers=bearer_headers("invalid-token"),
    )
    assert_eq(r401_bad.code, 401)

    // 2. Empty term -> empty entries, isPaginated=false, cursor=null
    let (r_empty, b_empty) = @http.get(
      "\{base_url}/api/unified-search?term=%20%20&limit=10",
      headers=bearer_headers("tok_eng"),
    )
    assert_eq(r_empty.code, 200)
    let j_empty = parse_json_obj(b_empty.text())
    assert_eq(j_empty.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(j_empty.get("cursor"), Some(Json::null()))
    match j_empty.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("empty term must return entries array")
    }

    // 3. Instrument hit via code + serial_no + /apps/calibrate prefix
    let (r_inst, b_inst) = @http.get(
      "\{base_url}/apps/calibrate/api/unified-search?term=CAL-SZ-0142",
      headers=bearer_headers("tok_op"),
    )
    assert_eq(r_inst.code, 200)
    let raw_inst = b_inst.text()
    // Ensure internal commercial/contact fields are NOT leaked
    assert_true(!raw_inst.contains("38000"))
    assert_true(!raw_inst.contains("0755-82910418"))
    let j_inst = parse_json_obj(raw_inst)
    let mut found_inst = false
    let mut found_job = false
    match j_inst.get("entries") {
      Some(Array(arr)) => {
        assert_true(arr.length() >= 2)
        for e in arr {
          assert_valid_search_entry(e)
          match e {
            Object(em) =>
              match em.get("id") {
                Some(String("instrument:inst_sz_0142")) => {
                  found_inst = true
                  assert_eq(
                    em.get("title"),
                    Some(Json::string("CAL-SZ-0142 · 数显游标卡尺")),
                  )
                }
                Some(String("job:job_sz_0142_2026")) => found_job = true
                _ => ()
              }
            _ => ()
          }
        }
      }
      _ => abort("expected entries for CAL-SZ-0142")
    }
    assert_true(found_inst)
    assert_true(found_job)

    // 4. Certificate hit via `q=` fallback + English Accept-Language
    let (r_cert, b_cert) = @http.get(
      "\{base_url}/api/unified-search?term=&q=CERT-2026-0418",
      headers=bearer_headers("tok_eng", lang="en-US"),
    )
    assert_eq(r_cert.code, 200)
    let raw_cert = b_cert.text()
    assert_true(raw_cert.contains("Certificate"))
    assert_true(raw_cert.contains("Passed"))
    let j_cert = parse_json_obj(raw_cert)
    match j_cert.get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 1)
        assert_valid_search_entry(arr[0])
      }
      _ => abort("expected 1 certificate hit")
    }

    // 5. OOT Impact Assessment hit via assessment_no / affected work order
    let (r_oot, b_oot) = @http.get(
      "\{base_url}/api/unified-search?term=IA-2026-0009",
      headers=bearer_headers("tok_eng", lang="zh"),
    )
    assert_eq(r_oot.code, 200)
    let raw_oot = b_oot.text()
    assert_true(raw_oot.contains("超差评估"))
    let j_oot = parse_json_obj(raw_oot)
    match j_oot.get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 1)
        assert_valid_search_entry(arr[0])
      }
      _ => abort("expected 1 impact assessment hit")
    }

    // 6. Cursor pagination (limit=2, cursor=0 -> cursor="2" -> next page -> cursor=999 empty)
    let (r_p1, b_p1) = @http.get(
      "\{base_url}/api/unified-search?term=2026&limit=2&cursor=0",
      headers=bearer_headers("tok_eng"),
    )
    assert_eq(r_p1.code, 200)
    let j_p1 = parse_json_obj(b_p1.text())
    assert_eq(j_p1.get("isPaginated"), Some(Json::boolean(true)))
    assert_eq(j_p1.get("cursor"), Some(Json::string("2")))
    let p1_ids : Array[String] = []
    match j_p1.get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 2)
        for e in arr {
          assert_valid_search_entry(e)
          match e {
            Object(em) =>
              match em.get("id") {
                Some(String(id)) => p1_ids.push(id)
                _ => ()
              }
            _ => ()
          }
        }
      }
      _ => abort("expected 2 entries on page 1")
    }

    let (r_p2, b_p2) = @http.get(
      "\{base_url}/api/unified-search?term=2026&limit=2&cursor=2",
      headers=bearer_headers("tok_eng"),
    )
    assert_eq(r_p2.code, 200)
    let j_p2 = parse_json_obj(b_p2.text())
    match j_p2.get("entries") {
      Some(Array(arr)) => {
        assert_true(arr.length() >= 1)
        for e in arr {
          assert_valid_search_entry(e)
          match e {
            Object(em) =>
              match em.get("id") {
                Some(String(id)) => assert_true(!p1_ids.contains(id))
                _ => ()
              }
            _ => ()
          }
        }
      }
      _ => abort("expected entries on page 2")
    }

    let (r_end, b_end) = @http.get(
      "\{base_url}/api/unified-search?term=2026&limit=10&cursor=999",
      headers=bearer_headers("tok_eng"),
    )
    assert_eq(r_end.code, 200)
    let j_end = parse_json_obj(b_end.text())
    assert_eq(j_end.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(j_end.get("cursor"), Some(Json::null()))
    match j_end.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("expected 0 entries past end")
    }
  })
}
