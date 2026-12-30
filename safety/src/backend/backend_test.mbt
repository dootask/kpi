///|
/// Unit tests verifying all PRD §04 domain invariants & acceptance cases for Safety Incident.

///|
fn make_user(
  userid : Int32,
  nickname : String,
  is_admin~ : Bool = false,
  is_safety_manager~ : Bool = false,
  is_medical_hr~ : Bool = false,
  is_investigator~ : Bool = false,
) -> AuthUser {
  {
    userid,
    nickname,
    email: "\{nickname}@example.com",
    avatar: "",
    is_admin,
    is_safety_manager,
    is_medical_hr,
    is_investigator,
    token: "test-token-\{userid}",
  }
}

///|
test "seed data contains SI-TH-260503-004 and missing workhours project yields em-dash" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()

  let inc = store.get_incident_by_id("SI-TH-260503-004")
  inspect(inc is Some(_), content="true")
  guard inc is Some(si) else { fail("missing seed incident") }
  assert_eq(si.location, "负二层东区")
  assert_eq(si.crew_name, "土建三班")
  assert_eq(si.reporter_name, "赵磊")
  assert_eq(si.evidence_count, 4)

  // Project with missing workhours (proj_zjh) MUST display "—" instead of 0
  let metrics_zjh = store.get_metrics("proj_zjh", "", "", "")
  guard metrics_zjh is Object(mz) else { fail("metrics not object") }
  assert_eq(json_str(mz, "trirDisplay", ""), "—")
  assert_eq(json_str(mz, "nearMissRateDisplay", ""), "—")
  assert_eq(json_bool(mz, "workhoursMissing", false), true)
  match mz.get("trir") {
    Some(Null) => ()
    _ => fail("trir should be null when workhours missing")
  }

  // Project with recorded workhours (proj_thzg: 100,000h, 1 recordable injury -> TRIR 2.00)
  let metrics_th = store.get_metrics("proj_thzg", "", "", "")
  guard metrics_th is Object(mt) else { fail("metrics not object") }
  assert_eq(json_str(mt, "trirDisplay", ""), "2.00")
  assert_eq(json_bool(mt, "workhoursMissing", true), false)
}

///|
test "emergency report immediately creates auto-isolation scene control" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()

  let reporter = make_user(210, "王现场")
  let body : Map[String, Json] = Map([])
  body["projectId"] = Json::string("proj_thzg")
  body["title"] = Json::string("东侧基坑支护渗水紧急险情")
  body["incidentType"] = Json::string("environmental")
  body["severity"] = Json::string("emergency")
  body["location"] = Json::string("负三层东侧支护墙")
  body["peopleCount"] = Json::number(3.0)
  body["clientSeq"] = Json::string("offline-emg-001")

  let (inc, deduped, auto_ctrl) = store.create_incident(body, reporter)
  assert_eq(deduped, false)
  assert_eq(inc.severity, "emergency")
  guard auto_ctrl is Some(ctrl) else { fail("expected auto isolation control") }
  assert_eq(ctrl.control_type, "isolation")
  assert_eq(ctrl.auto_generated, true)
  assert_eq(ctrl.priority, "urgent")

  // Duplicate offline clientSeq returns existing without creating a second incident
  let (inc2, deduped2, _) = store.create_incident(body, reporter)
  assert_eq(deduped2, true)
  assert_eq(inc2.id, inc.id)
}

///|
test "injured person identity is masked for ordinary roles and visible to authorized medical/HR or ACL" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()

  let ordinary = make_user(501, "普通施工员")
  let medical = make_user(105, "林医生", is_medical_hr=true)
  let manager = make_user(102, "周敏", is_safety_manager=true)

  // Ordinary role sees masked "***" and empty contact/medical notes
  let detail_ord = store.get_incident_detail("inc_si_002", ordinary)
  guard detail_ord is Object(m_ord) else { fail("detail not object") }
  assert_eq(json_bool(m_ord, "canViewPeoplePii", true), false)
  guard m_ord.get("people") is Some(Array(p_ord)) && p_ord.length() > 0 else {
    fail("expected people array")
  }
  guard p_ord[0] is Object(po) else { fail("person not object") }
  assert_eq(json_str(po, "fullName", ""), "***")
  assert_eq(json_str(po, "contactPhone", "x"), "")
  assert_eq(json_str(po, "medicalNotes", "x"), "")
  assert_eq(json_bool(po, "masked", false), true)

  // Medical/HR role sees real name and medical details
  let detail_med = store.get_incident_detail("inc_si_002", medical)
  guard detail_med is Object(m_med) else { fail("detail not object") }
  assert_eq(json_bool(m_med, "canViewPeoplePii", false), true)
  guard m_med.get("people") is Some(Array(p_med)) && p_med.length() > 0 else {
    fail("expected people array")
  }
  guard p_med[0] is Object(pm) else { fail("person not object") }
  assert_eq(json_str(pm, "fullName", ""), "张建国")
  assert_eq(json_bool(pm, "masked", true), false)

  // Grant per-incident ACL to ordinary user -> now authorized for this incident
  let acl_body : Map[String, Json] = Map([])
  acl_body["userid"] = Json::number(501.0)
  acl_body["userName"] = Json::string("普通施工员")
  acl_body["roleScope"] = Json::string("hr")
  acl_body["reason"] = Json::string("协助工伤慰问专案授权")
  let _ = store.grant_people_acl("inc_si_002", acl_body, manager)

  let detail_after = store.get_incident_detail("inc_si_002", ordinary)
  guard detail_after is Object(m_after) else { fail("detail not object") }
  assert_eq(json_bool(m_after, "canViewPeoplePii", false), true)
}

///|
test "severity upgrade requires basis and downgrade requires safety manager approval" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()

  let reporter = make_user(206, "孙涛")
  let manager = make_user(102, "周敏", is_safety_manager=true)

  // Upgrade without basis -> BadRequest
  let up_no_basis : Map[String, Json] = Map([])
  up_no_basis["severity"] = Json::string("major")
  let mut up_blocked = false
  try {
    let _ = store.triage_incident("inc_si_005", up_no_basis, manager)
  } catch {
    @plugin_kit.BadRequest(code, _) => up_blocked = code == "SEVERITY_UPGRADE_BASIS_REQUIRED"
    _ => ()
  }
  assert_eq(up_blocked, true)

  // Upgrade with basis -> succeeds
  up_no_basis["severityReason"] = Json::string("临边落差 6 米，存在高坠风险")
  let (upgraded, _) = store.triage_incident("inc_si_005", up_no_basis, manager)
  assert_eq(upgraded.severity, "major")

  // Downgrade by ordinary user -> Forbidden
  let down_body : Map[String, Json] = Map([])
  down_body["severity"] = Json::string("minor")
  down_body["downgradeApprovalNote"] = Json::string("已加固")
  let mut down_forbidden = false
  try {
    let _ = store.triage_incident("inc_si_005", down_body, reporter)
  } catch {
    @plugin_kit.Forbidden(_) => down_forbidden = true
    _ => ()
  }
  assert_eq(down_forbidden, true)

  // Downgrade by safety manager with approval note -> succeeds
  let (downgraded, _) = store.triage_incident("inc_si_005", down_body, manager)
  assert_eq(downgraded.severity, "minor")
}

///|
test "verification fail auto-reopens action and incident; reporter cannot self-close; closed is read-only" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()

  let reporter = make_user(203, "赵磊")
  let manager = make_user(102, "周敏", is_safety_manager=true)

  // Verify ca_004_1 with result=fail -> action reopened + incident reopened!
  let fail_body : Map[String, Json] = Map([])
  fail_body["result"] = Json::string("fail")
  fail_body["reason"] = Json::string("现场抽检仍有 3 块旧木跳板未替换")
  let (act1, _, inc_after_fail) = store.verify_action("ca_004_1", fail_body, manager)
  assert_eq(act1.status, "reopened")
  assert_eq(act1.reopen_count, 1)
  assert_eq(inc_after_fail.status, "reopened")

  // Pass both corrective actions on inc_si_004
  let pass_body : Map[String, Json] = Map([])
  pass_body["result"] = Json::string("pass")
  pass_body["reason"] = Json::string("全部更换完毕并通过验收")
  let _ = store.verify_action("ca_004_1", pass_body, manager)
  let (_, _, inc_verifying) = store.verify_action("ca_004_2", pass_body, manager)
  assert_eq(inc_verifying.status, "verifying")

  // Reporter (203) attempts to self-close -> MUST be rejected (Forbidden)!
  let close_body : Map[String, Json] = Map([])
  close_body["closeNote"] = Json::string("整改完成申请关闭")
  let mut self_close_blocked = false
  try {
    let _ = store.close_incident("inc_si_004", close_body, reporter)
  } catch {
    @plugin_kit.Forbidden(_) => self_close_blocked = true
    _ => ()
  }
  assert_eq(self_close_blocked, true)

  // Independent safety manager (102) closes incident -> succeeds
  let closed = store.close_incident("inc_si_004", close_body, manager)
  assert_eq(closed.status, "closed")
  assert_eq(closed.closed_by, 102)

  // Direct edit on closed incident MUST be rejected (409 Conflict)
  let mut readonly_blocked = false
  try {
    let edit_body : Map[String, Json] = Map([])
    edit_body["description"] = Json::string("试图篡改关闭后的原始事实")
    let _ = store.triage_incident("inc_si_004", edit_body, manager)
  } catch {
    @plugin_kit.Conflict(code, _) => readonly_blocked = code == "INCIDENT_CLOSED_READONLY"
    _ => ()
  }
  assert_eq(readonly_blocked, true)

  // Append-only addendum after close succeeds and increments version_no
  let add_body : Map[String, Json] = Map([])
  add_body["reason"] = Json::string("月度安全回头看复核")
  add_body["content"] = Json::string("镀锌钢跳板使用良好，无松动变形。")
  let addendum = store.add_incident_addendum("inc_si_004", add_body, manager)
  assert_eq(addendum.version_no, 2)
}

///|
test "root cause rejects non_compliance only; offline blocks high-risk actions; CSV export is anonymized & formula-safe" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()

  let inv_user = make_user(103, "马工", is_investigator=true)

  // Non-compliance only -> rejected
  let rc_only : Map[String, Json] = Map([])
  rc_only["causeCategory"] = Json::string("direct")
  rc_only["factorCode"] = Json::string("non_compliance")
  rc_only["description"] = Json::string("工人未遵守规程")
  let inv_body : Map[String, Json] = Map([])
  inv_body["rootCauses"] = Json::array([Json::object(rc_only)])
  let mut nc_blocked = false
  try {
    let _ = store.save_investigation("inc_si_005", inv_body, inv_user)
  } catch {
    @plugin_kit.BadRequest(code, _) => nc_blocked = code == "NON_COMPLIANCE_ONLY_FORBIDDEN"
    _ => ()
  }
  assert_eq(nc_blocked, true)

  // Offline sync blocks high-risk close action
  let bad_ev : Map[String, Json] = Map([])
  bad_ev["action"] = Json::string("close")
  bad_ev["clientSeq"] = Json::string("seq-bad-1")
  let sync_body : Map[String, Json] = Map([])
  sync_body["events"] = Json::array([Json::object(bad_ev)])
  let sync_res = store.sync_offline_events(sync_body, inv_user)
  guard sync_res is Object(sm) else { fail("sync res not object") }
  assert_eq(json_int(sm, "rejected", 0), 1)

  // CSV export masks names, never leaks injured person "张建国", and escapes formulas
  let csv = store.export_incidents_csv("", "all", "all", "all", "", "", "")
  assert_eq(csv.contains("SI-TH-260503-004"), true)
  assert_eq(csv.contains("张建国"), false)
  assert_eq(csv_safe_cell("=CMD()").has_prefix("'") || csv_safe_cell("=CMD()").has_prefix("\"'"), true)
}

///|
fn parse_test_obj(raw : String) -> Map[String, Json] {
  let j = @json.parse(raw) catch { e => abort("Invalid JSON: \{e}\nraw=\{raw}") }
  match j {
    Object(m) => m
    _ => abort("Expected JSON object, got: \{raw}")
  }
}

///|
fn auth_headers(
  token : String,
  lang~ : String = "zh",
) -> Map[@http.CaseInsensitiveString, String] {
  let h : Map[@http.CaseInsensitiveString, String] = Map([])
  h[@http.CaseInsensitiveString("Authorization")] = "Bearer \{token}"
  h[@http.CaseInsensitiveString("Accept-Language")] = lang
  h
}

///|
fn assert_valid_search_entry(entry_json : Json) -> Map[String, Json] raise {
  guard entry_json is Object(entry) else { abort("entry must be JSON object") }
  let id = json_str(entry, "id", "")
  let title = json_str(entry, "title", "")
  let desc = json_str(entry, "desc", "")
  let activity = json_str(entry, "activity", "")
  assert_true(id != "")
  assert_true(title != "")
  assert_true(activity != "")
  assert_true(!title.to_lower().contains("dootask"))
  assert_true(!desc.to_lower().contains("dootask"))
  match entry.get("icon") {
    Some(String(_)) => ()
    _ => abort("entry.icon must be string")
  }
  match entry.get("tags") {
    Some(Array(tags)) => {
      assert_true(tags.length() <= 3)
      for t in tags {
        guard t is Object(tm) else { abort("tag must be object") }
        let name = json_str(tm, "name", "")
        let tone = json_str(tm, "tone", "")
        assert_true(name != "")
        assert_true(!name.to_lower().contains("dootask"))
        assert_true(
          tone == "success" ||
          tone == "danger" ||
          tone == "warning" ||
          tone == "info" ||
          tone == "muted",
        )
      }
    }
    _ => abort("entry.tags must be array")
  }
  match entry.get("open") {
    Some(Object(open_obj)) => {
      assert_eq(open_obj.get("key"), Some(Json::string("home")))
      match open_obj.get("query") {
        Some(Object(q)) =>
          for _, v in q {
            match v {
              String(_) | Number(_, ..) | True | False => ()
              _ => abort("open.query values must be flat string|number|boolean")
            }
          }
        _ => abort("open.query must be object")
      }
    }
    _ => abort("entry.open must be object")
  }
  entry
}

///|
async fn with_safety_test_server(
  run : async (AppState, String) -> Unit,
) -> Unit {
  let tmp = @fs.tmpdir(prefix="safety_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })
  let sdir = "\{tmp}/public"
  let udir = "\{tmp}/uploads"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(udir, permission=0o755, recursive=true, allow_exist=true)

  let config : AppConfig = {
    db_path: "\{tmp}/safety.db",
    uploads_dir: udir,
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "safety",
    app_secret: "",
    admin_user_ids: [102],
    medical_hr_user_ids: [105],
    investigator_user_ids: [103],
    skip_seed: false,
    version: APP_VERSION,
    dev_bypass_auth: false,
  }
  let app = AppState::init(config)
  defer app.close()
  app.set_auth_hook(
    Some(tok => {
      if tok == "ordinary-token" {
        Some(make_user(501, "普通施工员"))
      } else if tok == "medical-token" {
        Some(make_user(105, "林医生", is_medical_hr=true))
      } else if tok == "manager-token" {
        Some(make_user(102, "周敏", is_admin=true, is_safety_manager=true))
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
async test "unified-search enforces auth, empty term, core entity hits, ACL privacy filtering, pagination, and i18n" {
  with_safety_test_server((app, base_url) => {
    // 1) Unauthenticated -> 401
    let (r401, _) = @http.get("\{base_url}/api/unified-search?term=脚手架")
    assert_eq(r401.code, 401)

    // 2) Empty / whitespace term -> empty result with isPaginated=false, cursor=null
    let (r_empty, b_empty) = @http.get(
      "\{base_url}/api/unified-search?term=",
      headers=auth_headers("ordinary-token"),
    )
    assert_eq(r_empty.code, 200)
    let m_empty = parse_test_obj(b_empty.text())
    assert_eq(m_empty.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(m_empty.get("cursor"), Some(Json::null()))
    match m_empty.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("empty term entries must be array")
    }

    // 3) Core entities via `q` fallback & `term`:
    //    - Incident by incident_no (SI-TH-260503-004)
    let (r_inc, b_inc) = @http.get(
      "\{base_url}/api/unified-search?q=SI-TH-260503-004",
      headers=auth_headers("ordinary-token"),
    )
    assert_eq(r_inc.code, 200)
    let m_inc = parse_test_obj(b_inc.text())
    match m_inc.get("entries") {
      Some(Array(arr)) => {
        assert_true(arr.length() >= 1)
        let e0 = assert_valid_search_entry(arr[0])
        assert_eq(json_str(e0, "id", ""), "inc_si_004")
        match e0.get("open") {
          Some(Object(op)) =>
            match op.get("query") {
              Some(Object(q)) =>
                assert_eq(json_str(q, "incidentId", ""), "inc_si_004")
              _ => abort("missing open.query")
            }
          _ => abort("missing open")
        }
      }
      _ => abort("expected entries for SI-TH-260503-004")
    }

    //    - CAPA corrective action (CA-260503-01)
    let (r_act, b_act) = @http.get(
      "\{base_url}/api/unified-search?term=CA-260503-01",
      headers=auth_headers("ordinary-token"),
    )
    assert_eq(r_act.code, 200)
    match parse_test_obj(b_act.text()).get("entries") {
      Some(Array(arr)) => {
        assert_true(arr.length() >= 1)
        let e0 = assert_valid_search_entry(arr[0])
        assert_eq(json_str(e0, "id", ""), "ca_004_1")
        match e0.get("open") {
          Some(Object(op)) =>
            match op.get("query") {
              Some(Object(q)) => {
                assert_eq(json_str(q, "tab", ""), "actions")
                assert_eq(json_str(q, "incidentId", ""), "inc_si_004")
                assert_eq(json_str(q, "detailTab", ""), "actions")
                assert_eq(json_str(q, "actionId", ""), "ca_004_1")
              }
              _ => abort("missing action open.query")
            }
          _ => abort("missing action open")
        }
      }
      _ => abort("expected action hit")
    }

    //    - Scene control (sc_002_auto via LOTO / 紧急自动派发)
    let (r_ctrl, b_ctrl) = @http.get(
      "\{base_url}/api/unified-search?term=紧急自动派发",
      headers=auth_headers("ordinary-token"),
    )
    assert_eq(r_ctrl.code, 200)
    match parse_test_obj(b_ctrl.text()).get("entries") {
      Some(Array(arr)) => {
        assert_true(arr.length() >= 1)
        let e0 = assert_valid_search_entry(arr[0])
        assert_eq(json_str(e0, "id", ""), "sc_002_auto")
      }
      _ => abort("expected scene control hit")
    }

    //    - Regulatory packet (RP-TH-260428-001)
    let (r_pkt, b_pkt) = @http.get(
      "\{base_url}/api/unified-search?term=RP-TH-260428-001",
      headers=auth_headers("ordinary-token"),
    )
    assert_eq(r_pkt.code, 200)
    match parse_test_obj(b_pkt.text()).get("entries") {
      Some(Array(arr)) => {
        assert_true(arr.length() >= 1)
        let e0 = assert_valid_search_entry(arr[0])
        assert_eq(json_str(e0, "id", ""), "rp_001")
      }
      _ => abort("expected regulatory packet hit")
    }

    //    - Project (TH-2026)
    let (r_proj, b_proj) = @http.get(
      "\{base_url}/api/unified-search?term=TH-2026",
      headers=auth_headers("ordinary-token"),
    )
    assert_eq(r_proj.code, 200)
    match parse_test_obj(b_proj.text()).get("entries") {
      Some(Array(arr)) => {
        assert_true(arr.length() >= 1)
        let e0 = assert_valid_search_entry(arr[0])
        assert_eq(json_str(e0, "id", ""), "proj_thzg")
      }
      _ => abort("expected project hit")
    }

    // 4) Permission / ACL visibility filtering on restricted injured person ("张建国"):
    //    - Ordinary user MUST get 0 hits (strict PII isolation)
    let (r_ord_pii, b_ord_pii) = @http.get(
      "\{base_url}/api/unified-search?term=张建国",
      headers=auth_headers("ordinary-token"),
    )
    assert_eq(r_ord_pii.code, 200)
    match parse_test_obj(b_ord_pii.text()).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("ordinary user must not see restricted injured person")
    }

    //    - Medical/HR user sees restricted person hit without phone number leak
    let (r_med_pii, b_med_pii) = @http.get(
      "\{base_url}/api/unified-search?term=张建国",
      headers=auth_headers("medical-token"),
    )
    assert_eq(r_med_pii.code, 200)
    match parse_test_obj(b_med_pii.text()).get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 1)
        let e0 = assert_valid_search_entry(arr[0])
        assert_eq(json_str(e0, "id", ""), "ip_002_1")
        assert_eq(json_str(e0, "desc", "").contains("13800134521"), false)
        match e0.get("open") {
          Some(Object(op)) =>
            match op.get("query") {
              Some(Object(q)) => {
                assert_eq(json_str(q, "incidentId", ""), "inc_si_002")
                assert_eq(json_str(q, "detailTab", ""), "people")
              }
              _ => abort("missing people open.query")
            }
          _ => abort("missing people open")
        }
      }
      _ => abort("medical/HR user must see authorized injured person")
    }

    //    - Grant per-incident ACL to ordinary user -> now sees inc_si_002 person, still NOT inc_si_004 ("王海峰")
    let mgr = make_user(102, "周敏", is_admin=true, is_safety_manager=true)
    let acl_body : Map[String, Json] = Map([])
    acl_body["userid"] = Json::number(501.0)
    acl_body["userName"] = Json::string("普通施工员")
    acl_body["roleScope"] = Json::string("hr")
    acl_body["reason"] = Json::string("单案授权测试")
    let _ = app.store.grant_people_acl("inc_si_002", acl_body, mgr)

    let (r_ord_after, b_ord_after) = @http.get(
      "\{base_url}/api/unified-search?term=张建国",
      headers=auth_headers("ordinary-token"),
    )
    assert_eq(r_ord_after.code, 200)
    match parse_test_obj(b_ord_after.text()).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 1)
      _ => abort("ordinary user with ACL should see inc_si_002 person")
    }
    let (r_ord_other, b_ord_other) = @http.get(
      "\{base_url}/api/unified-search?term=王海峰",
      headers=auth_headers("ordinary-token"),
    )
    assert_eq(r_ord_other.code, 200)
    match parse_test_obj(b_ord_other.text()).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("ordinary user must NOT see other incident restricted person")
    }

    // 5) Pagination (limit=1, cursor=0 -> cursor=1 -> past end) & English Accept-Language tags
    let (r_p1, b_p1) = @http.get(
      "\{base_url}/api/unified-search?term=脚手架&limit=1",
      headers=auth_headers("ordinary-token", lang="en-US"),
    )
    assert_eq(r_p1.code, 200)
    let p1 = parse_test_obj(b_p1.text())
    assert_eq(p1.get("isPaginated"), Some(Json::boolean(true)))
    assert_eq(p1.get("cursor"), Some(Json::string("1")))
    let mut id_p1 = ""
    match p1.get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 1)
        let e0 = assert_valid_search_entry(arr[0])
        id_p1 = json_str(e0, "id", "")
        // Verify English tag adaptation
        match e0.get("tags") {
          Some(Array(tags)) => {
            assert_true(tags.length() >= 1)
            guard tags[0] is Object(t0) else { abort("tag0 not obj") }
            assert_eq(json_str(t0, "name", ""), "Near Miss")
          }
          _ => abort("missing tags")
        }
      }
      _ => abort("missing p1 entries")
    }

    let (r_p2, b_p2) = @http.get(
      "\{base_url}/api/unified-search?term=脚手架&limit=1&cursor=1",
      headers=auth_headers("ordinary-token", lang="zh-CN"),
    )
    assert_eq(r_p2.code, 200)
    let p2 = parse_test_obj(b_p2.text())
    match p2.get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 1)
        let e1 = assert_valid_search_entry(arr[0])
        assert_true(json_str(e1, "id", "") != id_p1)
      }
      _ => abort("missing p2 entries")
    }

    // Past-end cursor -> empty entries, isPaginated=false, cursor=null
    let (r_end, b_end) = @http.get(
      "\{base_url}/api/unified-search?term=脚手架&limit=10&cursor=999",
      headers=auth_headers("ordinary-token"),
    )
    assert_eq(r_end.code, 200)
    let m_end = parse_test_obj(b_end.text())
    assert_eq(m_end.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(m_end.get("cursor"), Some(Json::null()))
    match m_end.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("past-end entries must be empty")
    }
  })
}
