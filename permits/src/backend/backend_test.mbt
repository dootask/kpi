///|
fn make_user(
  userid : Int32,
  nickname : String,
  is_admin~ : Bool = false,
  is_safety_officer~ : Bool = false,
) -> @permits_server.AuthUser {
  {
    userid,
    nickname,
    email: "u\{userid}@example.com",
    avatar: "",
    is_admin,
    is_safety_officer,
    token: "tok_\{userid}",
  }
}

///|
test "seed data matches PRD PTW-TH-260504-009 scenario" {
  let store = @permits_server.Store::open(":memory:")
  defer store.close()

  let detail = store.get_permit_detail("PTW-TH-260504-009")
  assert_eq(detail.permit.permit_no, "PTW-TH-260504-009")
  assert_eq(detail.permit.area_name, "B1 机房")
  assert_eq(detail.permit.permit_type_code, "hot_work")
  assert_eq(detail.permit.applicant_name, "周强")
  assert_eq(detail.permit.guardian_name, "李雪")
  assert_eq(detail.permit.planned_start_at, "2026-05-04T01:00:00Z")
  assert_eq(detail.permit.planned_end_at, "2026-05-04T05:00:00Z")
  assert_eq(detail.isolations.length(), 3)
  assert_eq(detail.isolation_conservation.planned, 3)
  assert_eq(detail.isolation_conservation.verified, 3)
  assert_eq(detail.isolation_conservation.conserved, true)
  assert_eq(detail.gas_tests.length(), 1)
  assert_eq(detail.gas_tests[0].oxygen_pct, 20.8)
  assert_eq(detail.gas_tests[0].lel_pct, 0.0)
  assert_eq(detail.gas_tests[0].result, "pass")
  assert_eq(detail.missing_roles.length(), 0)
}

///|
test "missing safety officer signature blocks issuance and idempotency prevents duplicate issue" {
  let store = @permits_server.Store::open(":memory:")
  defer store.close()
  let safety = make_user(102, "王建国", is_safety_officer=true)

  // Seed PTW-TH-260504-010 is missing safety_officer signature
  let detail0 = store.get_permit_detail("ptw_th_260504_010")
  assert_true(detail0.missing_roles.contains("safety_officer"))

  let mut err_code = ""
  try {
    let _ = store.issue_permit("ptw_th_260504_010", Map([]), safety)
  } catch {
    e => err_code = @plugin_kit.api_fail_code(e)
  }
  assert_eq(err_code, "MISSING_REQUIRED_SIGNATURES")

  // Sign as safety officer, then issue with idempotency key
  let sign_body : Map[String, Json] = Map([])
  sign_body["role"] = Json::string("safety_officer")
  sign_body["decision"] = Json::string("approved")
  sign_body["comment"] = Json::string("现场安全核验通过")
  let signed = store.sign_permit("ptw_th_260504_010", sign_body, safety)
  assert_eq(signed.missing_roles.length(), 0)

  let issued1 = store.issue_permit(
    "ptw_th_260504_010",
    Map([]),
    safety,
    idempotency_key="idem-issue-010",
  )
  assert_eq(issued1.permit.status, "issued")

  // Replaying with the same idempotency_key succeeds idempotently without error
  let issued2 = store.issue_permit(
    "ptw_th_260504_010",
    Map([]),
    safety,
    idempotency_key="idem-issue-010",
  )
  assert_eq(issued2.permit.status, "issued")
}

///|
test "same-area overlapping exclusive permit raises 409 conflict unless waived by authorized role" {
  let store = @permits_server.Store::open(":memory:")
  defer store.close()
  let worker = make_user(301, "周强")
  let admin = make_user(101, "陈志远", is_admin=true)

  let body : Map[String, Json] = Map([])
  body["projectId"] = Json::string("prj_thzg_02")
  body["projectName"] = Json::string("天河智谷二期")
  body["areaId"] = Json::string("area_b1_mech")
  body["areaName"] = Json::string("B1 机房")
  body["permitTypeCode"] = Json::string("hot_work")
  body["title"] = Json::string("B1 机房南侧消防管道补焊")
  body["plannedStartAt"] = Json::string("2026-05-04T02:00:00Z")
  body["plannedEndAt"] = Json::string("2026-05-04T04:00:00Z")

  let mut conflict_status = 0
  let mut conflict_code = ""
  try {
    let _ = store.create_permit(body, worker)
  } catch {
    e => {
      conflict_status = @plugin_kit.api_fail_status(e)
      conflict_code = @plugin_kit.api_fail_code(e)
    }
  }
  assert_eq(conflict_status, 409)
  assert_eq(conflict_code, "AREA_TIME_CONFLICT")

  // Authorized admin waives conflict with explicit reason
  body["conflictWaived"] = Json::boolean(true)
  body["conflictWaiverReason"] = Json::string(
    "南北分区相距 18 米并设置独立防火隔离屏障与双监护人",
  )
  let created = store.create_permit(body, admin)
  assert_eq(created.permit.conflict_waived, true)
  assert_eq(created.permit.conflict_waived_by_name, "陈志远")
}

///|
test "gas test validity earlier than planned_start_at is rejected" {
  let store = @permits_server.Store::open(":memory:")
  defer store.close()
  let guardian = make_user(302, "李雪")

  let gas_body : Map[String, Json] = Map([])
  gas_body["testedAt"] = Json::string("2026-05-04T00:00:00Z")
  gas_body["validUntil"] = Json::string("2026-05-04T00:30:00Z")
  gas_body["oxygenPct"] = Json::number(20.8)
  gas_body["lelPct"] = Json::number(0.0)

  let mut err_code = ""
  try {
    let _ = store.record_gas_test("ptw_th_260504_009", gas_body, guardian)
  } catch {
    e => err_code = @plugin_kit.api_fail_code(e)
  }
  assert_eq(err_code, "GAS_TEST_VALIDITY_BEFORE_START")
}

///|
test "suspended permit over 2 hours requires reconfirmation before resume" {
  let store = @permits_server.Store::open(":memory:")
  defer store.close()
  let safety = make_user(102, "王建国", is_safety_officer=true)

  // ptw_th_260504_011 was suspended at 2026-05-04T01:30:00Z; resume at 03:45:00Z (135 min > 120 min)
  let resume_no_confirm : Map[String, Json] = Map([])
  resume_no_confirm["resumeAt"] = Json::string("2026-05-04T03:45:00Z")
  resume_no_confirm["reconfirmed"] = Json::boolean(false)

  let mut err_code = ""
  try {
    let _ = store.resume_permit("ptw_th_260504_011", resume_no_confirm, safety)
  } catch {
    e => err_code = @plugin_kit.api_fail_code(e)
  }
  assert_eq(err_code, "RECONFIRM_REQUIRED_AFTER_SUSPEND")

  // With explicit reconfirmation it resumes cleanly
  resume_no_confirm["reconfirmed"] = Json::boolean(true)
  resume_no_confirm["reconfirmNote"] = Json::string("更换备用风机并复测 O2 20.9%，准予复工")
  let resumed = store.resume_permit("ptw_th_260504_011", resume_no_confirm, safety)
  assert_eq(resumed.permit.status, "active")
  assert_eq(resumed.permit.reconfirmed_by_name, "王建国")
}

///|
test "closing permit with unremoved isolations requires residual risk record" {
  let store = @permits_server.Store::open(":memory:")
  defer store.close()
  let safety = make_user(102, "王建国", is_safety_officer=true)

  // ptw_th_260504_009 has 3 verified (unremoved) isolation points
  let close_body : Map[String, Json] = Map([])
  close_body["peopleCleared"] = Json::boolean(true)
  close_body["toolsCleared"] = Json::boolean(true)

  let mut err_code = ""
  try {
    let _ = store.close_permit("ptw_th_260504_009", close_body, safety)
  } catch {
    e => err_code = @plugin_kit.api_fail_code(e)
  }
  assert_eq(err_code, "UNREMOVED_ISOLATIONS_REQUIRE_RESIDUAL_RISK")

  // Converting unremoved points to residual risk closes cleanly
  close_body["recordResidualRisk"] = Json::boolean(true)
  close_body["residualRiskNote"] = Json::string(
    "ISO-B1-01/02/03 保留锁闭状态移交机电调试组，已登记遗留风险台账",
  )
  let closed = store.close_permit("ptw_th_260504_009", close_body, safety)
  assert_eq(closed.permit.status, "closed")
  assert_eq(closed.isolation_conservation.conserved, true)
  assert_eq(closed.isolation_conservation.residual_risk_count, 3)
}

///|
test "extension exceeding max duration is rejected; valid extension and personnel replacement spawn read-only version chain" {
  let store = @permits_server.Store::open(":memory:")
  defer store.close()
  let safety = make_user(102, "王建国", is_safety_officer=true)

  // ptw_th_260504_009 max_valid_until is 2026-05-04T09:00:00Z (8h from 01:00Z)
  let bad_ext : Map[String, Json] = Map([])
  bad_ext["newEndAt"] = Json::string("2026-05-04T10:30:00Z")
  bad_ext["reason"] = Json::string("焊缝返修需要延时")
  let mut err_code = ""
  try {
    let _ = store.extend_permit("ptw_th_260504_009", bad_ext, safety)
  } catch {
    e => err_code = @plugin_kit.api_fail_code(e)
  }
  assert_eq(err_code, "EXTENSION_EXCEEDS_MAX_DURATION")

  // Valid extension to 07:00Z (+2h) creates V2 and freezes V1 read-only
  let ok_ext : Map[String, Json] = Map([])
  ok_ext["newEndAt"] = Json::string("2026-05-04T07:00:00Z")
  ok_ext["reason"] = Json::string("排烟管支架探伤补焊延期 2 小时")
  let v2 = store.extend_permit("ptw_th_260504_009", ok_ext, safety)
  assert_eq(v2.permit.version, 2)
  assert_eq(v2.permit.is_latest, true)
  assert_eq(v2.permit.planned_end_at, "2026-05-04T07:00:00Z")
  assert_eq(v2.versions.length(), 2)

  // Attempting to mutate V1 must return 409 HISTORICAL_VERSION_READONLY
  let mut ro_code = ""
  try {
    let _ = store.suspend_permit(
      "ptw_th_260504_009",
      Map([("reason", Json::string("测试修改旧版"))]),
      safety,
    )
  } catch {
    e => ro_code = @plugin_kit.api_fail_code(e)
  }
  assert_eq(ro_code, "HISTORICAL_VERSION_READONLY")

  // Personnel replacement on V2 creates V3
  let ho : Map[String, Json] = Map([])
  ho["handoverType"] = Json::string("personnel_change")
  ho["roleChanged"] = Json::string("guardian")
  ho["toUserId"] = Json::number(309.0)
  ho["toUserName"] = Json::string("林敏")
  ho["summary"] = Json::string("午班监护人交接替换")
  let v3 = store.handover_permit(v2.permit.id, ho, safety)
  assert_eq(v3.permit.version, 3)
  assert_eq(v3.permit.guardian_name, "林敏")
  assert_eq(v3.versions.length(), 3)
}

///|
test "expired permit cannot be activated and QR verification desensitizes PII" {
  let store = @permits_server.Store::open(":memory:")
  defer store.close()
  let guardian = make_user(307, "黄婷")

  let mut err_code = ""
  try {
    let _ = store.activate_permit("ptw_th_260502_003", Map([]), guardian)
  } catch {
    e => err_code = @plugin_kit.api_fail_code(e)
  }
  assert_eq(err_code, "PERMIT_EXPIRED")

  // QR verification returns desensitized name & phone
  let verify_json = store.verify_permit_by_code("PTW-VERIFY-260504-009")
  let verify_str = verify_json.stringify()
  assert_true(verify_str.contains("\"verdict\":\"VALID\""))
  assert_true(verify_str.contains("138****9901"))
  assert_true(!verify_str.contains("13826109901"))
}

///|
test "offline sync blocks high-risk issue action and deduplicates safe draft actions" {
  let store = @permits_server.Store::open(":memory:")
  defer store.close()
  let safety = make_user(102, "王建国", is_safety_officer=true)

  let blocked_item : Map[String, Json] = Map([])
  blocked_item["deviceSeq"] = Json::string("dev-001")
  blocked_item["action"] = Json::string("issue")
  blocked_item["permitId"] = Json::string("ptw_th_260504_010")

  let safe_item : Map[String, Json] = Map([])
  safe_item["deviceSeq"] = Json::string("dev-002")
  safe_item["action"] = Json::string("shift_handover")
  safe_item["permitId"] = Json::string("ptw_th_260504_009")
  safe_item["payload"] = Json::object(
    Map([("summary", Json::string("班中交接：现场灭火器材状态正常"))]),
  )

  let res1 = store.sync_offline_queue(
    [Json::object(blocked_item), Json::object(safe_item)],
    safety,
  )
  let s1 = res1.stringify()
  assert_true(s1.contains("ONLINE_REVERIFY_REQUIRED"))
  assert_true(s1.contains("\"status\":\"applied\""))

  // Replaying dev-002 is deduplicated
  let res2 = store.sync_offline_queue([Json::object(safe_item)], safety)
  assert_true(res2.stringify().contains("duplicate_skipped"))
}

///|
test "CSV export sanitizes formula injection" {
  assert_eq(@permits_server.csv_safe_cell("=CMD()"), "'=CMD()")
  assert_eq(@permits_server.csv_safe_cell("+1+1"), "'+1+1")
  assert_eq(@permits_server.csv_safe_cell("正常标题"), "正常标题")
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
  let obj = match entry {
    Object(m) => m
    _ => abort("Entry must be object")
  }
  match obj.get("id") {
    Some(String(s)) => assert_true(s.trim().to_owned() != "")
    _ => abort("Missing non-empty id")
  }
  match obj.get("title") {
    Some(String(s)) => {
      assert_true(s.trim().to_owned() != "")
      assert_false(s.to_lower().contains("dootask"))
    }
    _ => abort("Missing non-empty title")
  }
  match obj.get("desc") {
    Some(String(s)) => assert_false(s.to_lower().contains("dootask"))
    _ => abort("Missing desc string")
  }
  match obj.get("activity") {
    Some(String(_)) => ()
    _ => abort("Missing activity string")
  }
  match obj.get("icon") {
    Some(String(_)) => ()
    _ => abort("Missing icon string")
  }
  let valid_tones : Array[String] = [
    "success", "danger", "warning", "info", "muted",
  ]
  match obj.get("tags") {
    Some(Array(tags)) => {
      assert_true(tags.length() <= 3)
      for t in tags {
        match t {
          Object(tm) => {
            match tm.get("name") {
              Some(String(n)) => {
                assert_true(n.trim().to_owned() != "")
                assert_false(n.to_lower().contains("dootask"))
              }
              _ => abort("Tag missing name")
            }
            match tm.get("tone") {
              Some(String(tone)) => assert_true(valid_tones.contains(tone))
              _ => abort("Tag missing tone")
            }
          }
          _ => abort("Tag must be object")
        }
      }
    }
    _ => abort("Missing tags array")
  }
  match obj.get("open") {
    Some(Object(om)) => {
      match om.get("key") {
        Some(String(k)) => assert_eq(k, "home")
        _ => abort("open.key must be home")
      }
      match om.get("query") {
        Some(Object(qm)) =>
          for _, v in qm {
            match v {
              String(_) | Number(_, ..) | True | False => ()
              _ => abort("open.query values must be flat string|number|boolean")
            }
          }
        _ => abort("open.query must be object")
      }
    }
    _ => abort("Missing open object")
  }
}

///|
test "unified search: empty term, core entities, PII filtering, pagination and i18n" {
  let store = @permits_server.Store::open(":memory:")
  defer store.close()
  let worker = make_user(301, "普通成员")
  let safety = make_user(102, "王建国", is_safety_officer=true)

  // 1. Empty / whitespace term returns empty response immediately
  let empty_obj = parse_json_obj(
    store.unified_search("   ", worker).stringify(),
  )
  match empty_obj.get("entries") {
    Some(Array(arr)) => assert_eq(arr.length(), 0)
    _ => abort("Expected empty entries array")
  }
  assert_eq(empty_obj.get("isPaginated"), Some(Json::boolean(false)))
  assert_eq(empty_obj.get("cursor"), Some(Json::null()))

  // 2. Core entity hits: permits, LOTO isolation points, gas tests, work areas, templates
  // Permit hit by permit_no
  let permit_res = parse_json_obj(
    store.unified_search("PTW-TH-260504-009", worker).stringify(),
  )
  let permit_entries = match permit_res.get("entries") {
    Some(Array(arr)) => arr
    _ => abort("Expected entries")
  }
  assert_true(permit_entries.length() >= 1)
  for e in permit_entries {
    assert_valid_search_entry(e)
  }
  let p0_str = permit_entries[0].stringify()
  assert_true(p0_str.contains("\"id\":\"permit:ptw_th_260504_009\""))
  assert_true(p0_str.contains("\"permit_id\":\"ptw_th_260504_009\""))
  // Normal worker must receive desensitized name (周*) and never raw PII
  assert_true(p0_str.contains("周*"))
  assert_false(p0_str.contains("周强"))
  assert_false(p0_str.contains("13826109901"))

  // LOTO isolation hit by point_no / lock_tag_no
  let iso_res = parse_json_obj(
    store.unified_search("LOTO-B1-209A", worker).stringify(),
  )
  let iso_entries = match iso_res.get("entries") {
    Some(Array(arr)) => arr
    _ => abort("Expected isolation entries")
  }
  assert_eq(iso_entries.length(), 1)
  assert_valid_search_entry(iso_entries[0])
  let iso_str = iso_entries[0].stringify()
  assert_true(iso_str.contains("\"id\":\"isolation:iso_009_1\""))
  assert_true(iso_str.contains("\"tab\":\"loto\""))
  assert_true(iso_str.contains("\"isolation_id\":\"iso_009_1\""))

  // Gas test hit by detector_no
  let gas_res = parse_json_obj(
    store.unified_search("MSA-ALTAIR-4XR-09", worker).stringify(),
  )
  let gas_entries = match gas_res.get("entries") {
    Some(Array(arr)) => arr
    _ => abort("Expected gas test entries")
  }
  assert_eq(gas_entries.length(), 1)
  assert_valid_search_entry(gas_entries[0])
  let gas_str = gas_entries[0].stringify()
  assert_true(gas_str.contains("\"id\":\"gas:gas_009_1\""))
  assert_true(gas_str.contains("\"tab\":\"gas\""))

  // Work area + permit + LOTO + gas multi-entity hit on "B1 机房"
  let b1_res = parse_json_obj(
    store.unified_search("B1 机房", safety, limit=20).stringify(),
  )
  let b1_str = Json::object(b1_res).stringify()
  assert_true(b1_str.contains("\"id\":\"permit:ptw_th_260504_009\""))
  assert_true(b1_str.contains("\"id\":\"isolation:iso_009_1\""))
  assert_true(b1_str.contains("\"id\":\"gas:gas_009_1\""))
  assert_true(b1_str.contains("\"id\":\"area:prj_thzg_02:area_b1_mech\""))

  // Permit template hit
  let tpl_res = parse_json_obj(
    store.unified_search("Hot Work", safety, is_en=true).stringify(),
  )
  let tpl_entries = match tpl_res.get("entries") {
    Some(Array(arr)) => arr
    _ => abort("Expected template entries")
  }
  assert_true(tpl_entries.length() >= 1)
  for e in tpl_entries {
    assert_valid_search_entry(e)
  }
  let tpl_str = Json::array(tpl_entries).stringify()
  assert_true(tpl_str.contains("\"id\":\"type:hot_work\""))
  assert_true(tpl_str.contains("\"view\":\"templates\""))
  assert_true(tpl_str.contains("Critical Risk"))

  // 3. Permission / PII filtering: normal user cannot probe by masked phone or applicant name
  let worker_phone = parse_json_obj(
    store.unified_search("13826109901", worker).stringify(),
  )
  match worker_phone.get("entries") {
    Some(Array(arr)) => assert_eq(arr.length(), 0)
    _ => abort("Expected entries")
  }
  let worker_name = parse_json_obj(
    store.unified_search("周强", worker).stringify(),
  )
  match worker_name.get("entries") {
    Some(Array(arr)) => assert_eq(arr.length(), 0)
    _ => abort("Expected entries")
  }
  // Safety officer / admin CAN search by applicant name and sees unmasked name (never phone)
  let safety_name = parse_json_obj(
    store.unified_search("周强", safety).stringify(),
  )
  let safety_entries = match safety_name.get("entries") {
    Some(Array(arr)) => arr
    _ => abort("Expected safety entries")
  }
  assert_true(safety_entries.length() >= 1)
  let safety_str = safety_entries[0].stringify()
  assert_true(safety_str.contains("周强"))
  assert_false(safety_str.contains("13826109901"))

  // 4. Cursor pagination on broad term ("2026")
  let p1 = parse_json_obj(
    store.unified_search("2026", safety, limit=2, cursor=0).stringify(),
  )
  let p1_entries = match p1.get("entries") {
    Some(Array(arr)) => arr
    _ => abort("Expected page 1 entries")
  }
  assert_eq(p1_entries.length(), 2)
  assert_eq(p1.get("isPaginated"), Some(Json::boolean(true)))
  assert_eq(p1.get("cursor"), Some(Json::string("2")))

  let p2 = parse_json_obj(
    store.unified_search("2026", safety, limit=2, cursor=2).stringify(),
  )
  let p2_entries = match p2.get("entries") {
    Some(Array(arr)) => arr
    _ => abort("Expected page 2 entries")
  }
  assert_eq(p2_entries.length(), 2)
  // Verify no overlap between page 1 and page 2
  let id1 = match p1_entries[0] {
    Object(m) => m.get("id")
    _ => None
  }
  let id3 = match p2_entries[0] {
    Object(m) => m.get("id")
    _ => None
  }
  assert_true(id1 != id3)

  // Out-of-range cursor returns empty and isPaginated=false
  let p_end = parse_json_obj(
    store.unified_search("2026", safety, limit=10, cursor=999).stringify(),
  )
  match p_end.get("entries") {
    Some(Array(arr)) => assert_eq(arr.length(), 0)
    _ => abort("Expected empty tail")
  }
  assert_eq(p_end.get("isPaginated"), Some(Json::boolean(false)))
  assert_eq(p_end.get("cursor"), Some(Json::null()))
}

///|
async test "HTTP GET /api/unified-search enforces auth, q fallback, Accept-Language, limit & cursor" {
  let tmp = @fs.tmpdir(prefix="permits_search_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })
  let sdir = "\{tmp}/public"
  let udir = "\{tmp}/uploads"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(udir, permission=0o755, recursive=true, allow_exist=true)

  let config : @permits_server.AppConfig = {
    db_path: "\{tmp}/permits.db",
    uploads_dir: udir,
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "permits",
    app_secret: "",
    admin_user_ids: [101],
    safety_officer_ids: [102],
    skip_seed: false,
    version: "0.1.0",
    dev_bypass_auth: false,
  }
  let app = @permits_server.AppState::init(config)
  defer app.close()
  app.set_auth_hook(
    Some(tok => {
      if tok == "safety-tok" {
        Some(make_user(102, "王建国", is_safety_officer=true))
      } else if tok == "member-tok" {
        Some(make_user(301, "周强"))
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

    // 1. Unauthenticated request returns 401
    let (r_unauth, _) = @http.get("\{base_url}/api/unified-search?term=B1")
    assert_eq(r_unauth.code, 401)

    // 2. Empty term returns empty entries
    let zh_headers : Map[@http.CaseInsensitiveString, String] = Map([
      (@http.CaseInsensitiveString("Authorization"), "Bearer safety-tok"),
      (@http.CaseInsensitiveString("Accept-Language"), "zh-CN,zh;q=0.9"),
    ])
    let (r_empty, b_empty) = @http.get(
      "\{base_url}/api/unified-search?term=",
      headers=zh_headers,
    )
    assert_eq(r_empty.code, 200)
    let empty_obj = parse_json_obj(b_empty.text())
    assert_eq(empty_obj.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(empty_obj.get("cursor"), Some(Json::null()))

    // 3. q fallback + limit/cursor pagination + Chinese tags
    let (r_q, b_q) = @http.get(
      "\{base_url}/api/unified-search?q=PTW-TH&limit=2&cursor=0",
      headers=zh_headers,
    )
    assert_eq(r_q.code, 200)
    let q_obj = parse_json_obj(b_q.text())
    let q_entries = match q_obj.get("entries") {
      Some(Array(arr)) => arr
      _ => abort("Expected entries")
    }
    assert_eq(q_entries.length(), 2)
    assert_eq(q_obj.get("isPaginated"), Some(Json::boolean(true)))
    assert_eq(q_obj.get("cursor"), Some(Json::string("2")))
    for e in q_entries {
      assert_valid_search_entry(e)
    }

    // 4. English Accept-Language returns English tags + member PII masking
    let en_member_headers : Map[@http.CaseInsensitiveString, String] = Map([
      (@http.CaseInsensitiveString("Authorization"), "Bearer member-tok"),
      (@http.CaseInsensitiveString("Accept-Language"), "en-US,en;q=0.9"),
    ])
    let (r_en, b_en) = @http.get(
      "\{base_url}/api/unified-search?term=PTW-TH-260504-009&limit=5",
      headers=en_member_headers,
    )
    assert_eq(r_en.code, 200)
    let en_text = b_en.text()
    assert_true(en_text.contains("Hot Work"))
    assert_true(en_text.contains("Active"))
    assert_true(en_text.contains("周*"))
    assert_false(en_text.contains("周强"))
  })
}
