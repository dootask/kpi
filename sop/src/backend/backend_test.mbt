///|
/// Comprehensive MoonBit 1.0 Native tests covering PRD Acceptance Criteria SO-01 through SO-07,
/// state machines, DAG cycle/role checks, no-delegation acknowledgements, temperature 7℃ exception
/// branching + dual measurement retention, dual signoff separation & revocation, emergency withdrawal,
/// shift handoff gating & append-only amendments, recurring schedule dedupe & denominator separation.

///|
fn make_sop_user(
  userid : Int32,
  nickname : String,
  is_admin~ : Bool = false,
  is_owner~ : Bool = false,
  is_publisher~ : Bool = false,
  is_reviewer~ : Bool = false,
  is_executor~ : Bool = true,
) -> AuthUser {
  {
    userid,
    nickname,
    email: "\{userid}@qinghe.local",
    avatar: "",
    token: "tok-\{userid}",
    workspace_id: DEFAULT_WORKSPACE_ID,
    domain_id: DEFAULT_DOMAIN_ID,
    is_admin,
    is_owner,
    is_publisher,
    is_reviewer,
    is_executor,
    active: true,
  }
}

///|
fn chen_lu() -> AuthUser {
  make_sop_user(1001, "陈露", is_admin=true, is_owner=true)
}

///|
fn gu_ning() -> AuthUser {
  make_sop_user(1002, "顾宁", is_executor=true)
}

///|
fn xie_yun() -> AuthUser {
  make_sop_user(1003, "谢芸", is_publisher=true, is_reviewer=true)
}

///|
fn ma_chen() -> AuthUser {
  make_sop_user(1004, "马辰", is_executor=true)
}

///|
test "SO-01: DAG cycle path A->B->A rejected, critical step missing role blocked, author cannot self-approve" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let owner = chen_lu()
  let publisher = xie_yun()

  let (_, ver) = store.create_procedure_draft(
    "SOP-TEST-01",
    "测试环路与关键岗位",
    "测试",
    "SO-01",
    "",
    owner,
  )

  // 1. Cycle A -> B -> A must return cycle path and reject save
  let cyc_steps : Array[StepInput] = [
    {
      step_key: "A",
      position: 1,
      title: "步骤A",
      role_key: "morning_baker",
      reviewer_role_key: "",
      instructions: "",
      wiki_ref: "",
      image_url: "",
      critical: true,
      form_schema: "{}",
      signoff_mode: "single",
      expected_minutes: 5,
    },
    {
      step_key: "B",
      position: 2,
      title: "步骤B",
      role_key: "morning_baker",
      reviewer_role_key: "",
      instructions: "",
      wiki_ref: "",
      image_url: "",
      critical: true,
      form_schema: "{}",
      signoff_mode: "single",
      expected_minutes: 5,
    },
  ]
  let cyc_edges : Array[StepEdgeInput] = [
    { from_key: "A", to_key: "B", condition_json: "{\"op\":\"always\"}", label: "" },
    { from_key: "B", to_key: "A", condition_json: "{\"op\":\"always\"}", label: "" },
  ]
  let cyc_res = validate_steps_dag(cyc_steps, cyc_edges)
  assert_false(cyc_res.valid)
  assert_eq(cyc_res.errors[0].code, "CYCLE_DETECTED")
  assert_eq(cyc_res.errors[0].cycle_path, ["A", "B", "A"])

  let mut save_rejected = false
  try {
    let _ = store.save_procedure_steps(ver.id, cyc_steps, cyc_edges, 0, owner)
  } catch {
    @plugin_kit.BadRequest(code, _) => {
      assert_eq(code, "CYCLE_DETECTED")
      save_rejected = true
    }
    _ => ()
  }
  assert_true(save_rejected)

  // 2. Critical step without role_key cannot submit/publish
  let no_role_steps : Array[StepInput] = [
    {
      step_key: "S1",
      position: 1,
      title: "无岗位关键步",
      role_key: "",
      reviewer_role_key: "",
      instructions: "",
      wiki_ref: "",
      image_url: "",
      critical: true,
      form_schema: "{}",
      signoff_mode: "single",
      expected_minutes: 5,
    },
  ]
  let (_, val_no_role) = store.save_procedure_steps(
    ver.id,
    no_role_steps,
    [],
    0,
    owner,
  )
  assert_false(val_no_role.valid)
  assert_eq(val_no_role.errors[0].code, "CRITICAL_MISSING_ROLE")

  let mut submit_blocked = false
  try {
    let _ = store.submit_procedure_version(ver.id, "尝试提交", "initial", 0, owner)
  } catch {
    @plugin_kit.BadRequest(code, _) => {
      assert_eq(code, "CRITICAL_MISSING_ROLE")
      submit_blocked = true
    }
    _ => ()
  }
  assert_true(submit_blocked)

  // 3. Fix role_key, submit, then author (even if granted publisher) CANNOT self-approve
  let valid_steps : Array[StepInput] = [
    {
      step_key: "S1",
      position: 1,
      title: "合规步骤",
      role_key: "morning_baker",
      reviewer_role_key: "",
      instructions: "操作说明",
      wiki_ref: "",
      image_url: "",
      critical: true,
      form_schema: "{}",
      signoff_mode: "single",
      expected_minutes: 5,
    },
  ]
  let _ = store.save_procedure_steps(ver.id, valid_steps, [], 0, owner)
  let submitted = store.submit_procedure_version(
    ver.id,
    "首版提交",
    "initial",
    0,
    owner,
  )
  assert_eq(submitted.status, "in_review")

  let author_as_pub = make_sop_user(1001, "陈露", is_owner=true, is_publisher=true)
  let mut self_approve_blocked = false
  try {
    let _ = store.review_procedure_version(
      ver.id,
      "approve",
      "自批",
      0,
      author_as_pub,
    )
  } catch {
    @plugin_kit.Forbidden(_) => self_approve_blocked = true
    _ => ()
  }
  assert_true(self_approve_blocked)

  // Independent publisher Xie Yun can approve
  let approved = store.review_procedure_version(ver.id, "approve", "审核通过", 0, publisher)
  assert_eq(approved.status, "approved")
}

///|
test "SO-02: v1 run stays unchanged, v2 run blocked until Gu Ning personally signs, Chen Lu cannot sign for Gu Ning" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let chen = chen_lu()
  let gu = gu_ning()

  // Seeded v1 run stays on v1 and running despite v2 being effective
  let live_v1 = store.get_run("run-kd-v1-live")
  assert_eq(live_v1.version_id, "ver-kd-001-v1")
  assert_eq(live_v1.status, "running")

  // Verify v2 diff shows sanitize_tools change (3 min -> 5 min)
  let v1_steps = store.list_steps_for_version("ver-kd-001-v1")
  let v2_steps = store.list_steps_for_version("ver-kd-001-v2")
  let diff = compute_version_diff(v1_steps, v2_steps)
  assert_eq(diff.length(), 1)

  // Create new v2 run -> remains planned because Gu Ning has NOT acknowledged v2
  let v2_run = store.create_run(
    "ver-kd-001-v2",
    "site-hq",
    "2026-12-29",
    "Asia/Shanghai",
    actor=chen,
  )
  assert_eq(v2_run.status, "planned")

  // Starting v2 run is blocked with ACK_MISSING for Gu Ning
  let (started_opt, blockers) = store.start_run(v2_run.id, chen)
  assert_true(started_opt is None)
  assert_true(blockers.length() > 0)

  // Chen Lu (store manager/admin) attempting to click acknowledge on Gu Ning's requirement MUST be rejected!
  let mut delegation_blocked = false
  try {
    let _ = store.acknowledge_requirement("ack-v2-gu", "", chen)
  } catch {
    @plugin_kit.Forbidden(_) => delegation_blocked = true
    _ => ()
  }
  assert_true(delegation_blocked)

  // Gu Ning personally acknowledges v2
  let signed = store.acknowledge_requirement("ack-v2-gu", "", gu)
  assert_eq(signed.status, "acknowledged")
  assert_eq(signed.ack_actor_id, 1002)

  // v2 run automatically transitions to ready and can now start!
  let v2_ready = store.get_run(v2_run.id)
  assert_eq(v2_ready.status, "ready")
  let (started2, blockers2) = store.start_run(v2_run.id, chen)
  assert_eq(blockers2.length(), 0)
  assert_true(started2 is Some(_))
  assert_eq(store.get_run(v2_run.id).status, "running")
}

///|
test "SO-03: 7C temperature triggers exception branch & pause, critical sanitize cannot be skipped, both 7C & 3C retained" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let chen = chen_lu()
  let gu = gu_ning()

  // On seeded live v1 run, wash_hands is verified and check_fridge_temp (sr-live-2) is available
  let temp_vals : Map[String, Json] = Map([])
  temp_vals["temp_c"] = Json::number(7.0)
  let (sr_temp, run_after_7) = store.submit_step_run(
    "sr-live-2",
    temp_vals,
    [],
    "早班实测 7℃ 异常",
    0,
    gu,
  )
  assert_eq(sr_temp.status, "verified")
  assert_eq(run_after_7.status, "paused")
  assert_eq(run_after_7.pause_source, "exception")

  // Exception step temp_exception_action (sr-live-3) is now available; sanitize_tools (sr-live-4) stays pending!
  assert_eq(store.get_step_run("sr-live-3").status, "available")
  assert_eq(store.get_step_run("sr-live-4").status, "pending")

  // Cannot skip critical step sanitize_tools (nor opening_confirm)
  let mut skip_blocked = false
  try {
    let _ = store.skip_step_run("sr-live-4", "赶时间跳过消毒", chen)
  } catch {
    @plugin_kit.BadRequest(code, _) => {
      assert_eq(code, "CRITICAL_STEP_UNSKIPPABLE")
      skip_blocked = true
    }
    _ => ()
  }
  assert_true(skip_blocked)

  // Cannot directly resume run while exception step is unresolved
  let mut resume_blocked = false
  try {
    let _ = store.resume_run("run-kd-v1-live", "直接恢复", chen)
  } catch {
    @plugin_kit.Conflict(code, _) => {
      assert_eq(code, "EXCEPTION_UNRESOLVED")
      resume_blocked = true
    }
    _ => ()
  }
  assert_true(resume_blocked)

  // Store manager Chen Lu executes temp_exception_action with post-remediation 3C measurement
  let exc_vals : Map[String, Json] = Map([])
  exc_vals["disposal_note"] = Json::string("已隔离门封旁奶油并复位压缩机，待温度回落复测")
  exc_vals["recheck_temp_c"] = Json::number(3.0)
  let (sr_exc, run_resumed) = store.submit_step_run(
    "sr-live-3",
    exc_vals,
    [],
    "复测 3℃ 合格",
    0,
    chen,
  )
  assert_eq(sr_exc.status, "verified")
  assert_eq(run_resumed.status, "running")
  // Now sanitize_tools is unlocked!
  assert_eq(store.get_step_run("sr-live-4").status, "available")

  // Verify BOTH original 7C and post-remediation 3C measurements are preserved immutably!
  assert_true(store.get_step_run("sr-live-2").values_history_json.contains("7"))
  assert_true(store.get_step_run("sr-live-3").values_history_json.contains("3"))
}

///|
test "SO-04: Dual sign-off forbids self-review and rejects revoked reviewer from already-open page" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let chen = chen_lu()
  let gu = gu_ning()
  let xie = xie_yun()

  // Submit normal temp 2.5C so sanitize_tools becomes available
  let temp_vals : Map[String, Json] = Map([])
  temp_vals["temp_c"] = Json::number(2.5)
  let _ = store.submit_step_run("sr-live-2", temp_vals, [], "正常", 0, gu)
  assert_eq(store.get_step_run("sr-live-3").status, "not_applicable")
  assert_eq(store.get_step_run("sr-live-4").status, "available")

  // Gu Ning submits dual-signoff sanitize_tools -> status = submitted
  let san_vals : Map[String, Json] = Map([])
  san_vals["contact_minutes"] = Json::number(3.5)
  san_vals["sanitizer_batch"] = Json::string("XD-20261229-01")
  let (sr_sub, _) = store.submit_step_run("sr-live-4", san_vals, [], "消毒完成", 0, gu)
  assert_eq(sr_sub.status, "submitted")

  // 1. Same person (Gu Ning, even with reviewer flag) attempting dual review is REJECTED
  let gu_as_rev = make_sop_user(1002, "顾宁", is_reviewer=true)
  let mut self_signoff_blocked = false
  try {
    let _ = store.review_step_run("sr-live-4", "verified", "自签", 0, gu_as_rev)
  } catch {
    @plugin_kit.Forbidden(_) => self_signoff_blocked = true
    _ => ()
  }
  assert_true(self_signoff_blocked)

  // 2. Revoke Xie Yun's quality_reviewer assignment in DB while she already has the page open (cached AuthUser)
  let rev_item : Map[String, Json] = Map([])
  rev_item["siteId"] = Json::string("site-hq")
  rev_item["roleKey"] = Json::string("quality_reviewer")
  rev_item["userId"] = Json::number(1003.0)
  rev_item["userName"] = Json::string("谢芸")
  rev_item["validFrom"] = Json::string("2026-01-01")
  rev_item["validTo"] = Json::string("2027-12-31")
  rev_item["active"] = Json::boolean(false)
  let _ = store.upsert_role_assignments([rev_item], chen)

  // Submitting from Xie Yun's already-open page MUST be rejected & create NO reviewer signoff!
  let mut revoked_blocked = false
  try {
    let _ = store.review_step_run("sr-live-4", "verified", "撤权后提交", 0, xie)
  } catch {
    @plugin_kit.Forbidden(_) => revoked_blocked = true
    _ => ()
  }
  assert_true(revoked_blocked)
  assert_eq(store.get_step_run("sr-live-4").status, "submitted")
  let signoffs_after_revoke = store.list_step_signoffs("run-kd-v1-live").filter(
    fn(s) { s.step_run_id == "sr-live-4" && s.kind == "reviewer" },
  )
  assert_eq(signoffs_after_revoke.length(), 0)
}

///|
test "SO-05: Emergency version withdrawal pauses active runs and returns 409 on step submit/resume" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let gu = gu_ning()
  let xie = xie_yun()

  // Preview withdrawal on v1 shows run-kd-v1-live impacted
  let (_, preview_ids) = store.withdraw_procedure_version(
    "ver-kd-001-v1",
    "旧版 3 分钟消毒不满足新检疫要求",
    "请切换至 SOP-KD-001 v2（5 分钟消毒）",
    true,
    xie,
  )
  assert_true(preview_ids.contains("run-kd-v1-live"))
  assert_eq(store.get_run("run-kd-v1-live").status, "running")

  // Execute emergency withdrawal
  let (ver_w, paused_ids) = store.withdraw_procedure_version(
    "ver-kd-001-v1",
    "旧版 3 分钟消毒不满足新检疫要求",
    "请切换至 SOP-KD-001 v2（5 分钟消毒）",
    false,
    xie,
  )
  assert_eq(ver_w.status, "withdrawn")
  assert_true(paused_ids.contains("run-kd-v1-live"))

  // Running instance is immediately paused and keeps version_id = v1 (no silent upgrade!)
  let paused_run = store.get_run("run-kd-v1-live")
  assert_eq(paused_run.status, "paused")
  assert_eq(paused_run.pause_source, "withdrawal")
  assert_eq(paused_run.version_id, "ver-kd-001-v1")

  // Offline reconnect submit returns 409 Conflict and does NOT enter official completed record
  let vals : Map[String, Json] = Map([])
  vals["temp_c"] = Json::number(2.0)
  let mut submit_409 = false
  try {
    let _ = store.submit_step_run("sr-live-2", vals, [], "离线重连同步", 0, gu)
  } catch {
    @plugin_kit.Conflict(code, _) => {
      assert_eq(code, "VERSION_WITHDRAWN_PAUSED")
      submit_409 = true
    }
    _ => ()
  }
  assert_true(submit_409)
  assert_eq(store.get_step_run("sr-live-2").status, "available")

  // Resume is also blocked with 409
  let mut resume_409 = false
  try {
    let _ = store.resume_run("run-kd-v1-live", "尝试恢复", xie)
  } catch {
    @plugin_kit.Conflict(code, _) => {
      assert_eq(code, "VERSION_WITHDRAWN_BLOCKED")
      resume_409 = true
    }
    _ => ()
  }
  assert_true(resume_409)
}

///|
test "SO-06: Handoff to Ma Chen blocked until role authorization & v2 ack; post-completion amendment is append-only" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()
  let chen = chen_lu()
  let gu = gu_ning()
  let ma = ma_chen()

  // First let Gu Ning sign v2 and start a v2 run
  let _ = store.acknowledge_requirement("ack-v2-gu", "", gu)
  let v2_run = store.create_run(
    "ver-kd-001-v2",
    "site-hq",
    "2026-12-29",
    "Asia/Shanghai",
    actor=chen,
  )
  let _ = store.start_run(v2_run.id, chen)

  // Gu Ning hands off morning_baker to Ma Chen (who has neither morning_baker role nor v2 ack)
  let ho = store.create_handoff(
    v2_run.id,
    "morning_baker",
    1004,
    "马辰",
    "临时外出交班给代岗马辰",
    gu,
  )
  let (acc_fail, blockers) = store.accept_handoff(ho.id, ma)
  assert_true(acc_fail is None)
  assert_eq(blockers.length(), 2) // Missing BOTH morning_baker authorization AND v2 ack!

  // Grant Ma Chen morning_baker delegate authorization (auto-generates pending v2 ack requirement)
  let grant : Map[String, Json] = Map([])
  grant["siteId"] = Json::string("site-hq")
  grant["roleKey"] = Json::string("morning_baker")
  grant["userId"] = Json::number(1004.0)
  grant["userName"] = Json::string("马辰")
  grant["validFrom"] = Json::string("2026-01-01")
  grant["validTo"] = Json::string("2027-12-31")
  grant["active"] = Json::boolean(true)
  grant["isDelegate"] = Json::boolean(true)
  let _ = store.upsert_role_assignments([grant], chen)

  // Still blocked because Ma Chen hasn't personally acknowledged v2 yet!
  let (acc_fail2, blockers2) = store.accept_handoff(ho.id, ma)
  assert_true(acc_fail2 is None)
  assert_eq(blockers2.length(), 1)

  // Ma Chen signs his own v2 ack requirement
  let ma_reqs = store.list_ack_requirements(
    ma,
    scope="mine",
    status="pending",
    version_id="ver-kd-001-v2",
  )
  assert_eq(ma_reqs.length(), 1)
  let _ = store.acknowledge_requirement(ma_reqs[0].id, "", ma)

  // Now Ma Chen can accept the handoff!
  let (acc_ok, blockers3) = store.accept_handoff(ho.id, ma)
  assert_eq(blockers3.length(), 0)
  assert_true(acc_ok is Some(_))

  // Append-only post-completion amendment on completed run-kd-hist-4 leaves original step value intact!
  let orig_temp_before = store.get_step_run("sr-h4-2").values_json
  let delta : Map[String, Json] = Map([])
  delta["stepKey"] = Json::string("check_fridge_temp")
  delta["noteCorrection"] = Json::string("补正温度计编号为 THERM-HQ-02，实测值 2.8℃ 无变化")
  let amd = store.amend_completed_run(
    "run-kd-hist-4",
    "补录校准温度计编号备注",
    1003,
    "谢芸",
    delta,
    chen,
  )
  assert_eq(amd.run_id, "run-kd-hist-4")
  // Original record is untouched and auditable!
  assert_eq(store.get_step_run("sr-h4-2").values_json, orig_temp_before)
  assert_eq(store.list_run_amendments("run-kd-hist-4").length(), 1)
}

///|
test "SO-07: Recurring schedule deduplicates across restarts and metrics exclude cancelled runs from denominator" {
  let store = Store::open(":memory:", skip_seed=false)
  defer store.close()

  // Triggering the same schedule occurrence twice (simulating process restart replay) creates only 1 run
  let (r1, created1) = store.trigger_schedule_occurrence(
    "sched-hq-open",
    "2027-01-15",
    "2027-01-15@06:30",
  )
  let (r2, created2) = store.trigger_schedule_occurrence(
    "sched-hq-open",
    "2027-01-15",
    "2027-01-15@06:30",
  )
  assert_true(created1)
  assert_false(created2)
  assert_eq(r1.id, r2.id)

  // Seeded metrics (before adding the 2026-12-30 run) on a fresh store:
  // 5 due non-cancelled (4 completed + 1 running) + 1 cancelled -> completion rate MUST be 80% (8000 bps) with cancelledSeparate=1
  let store2 = Store::open(":memory:", skip_seed=false)
  defer store2.close()
  let metrics = store2.get_sop_metrics()
  guard metrics is Object(mm) else { fail("metrics should be json object") }
  guard mm.get("execution") is Some(Object(em)) else { fail("missing execution") }
  assert_eq(json_int(em, "dueNonCancelled", 0), 5)
  assert_eq(json_int(em, "completed", 0), 4)
  assert_eq(json_int(em, "cancelledSeparate", 0), 1)
  assert_eq(json_int(em, "completionRateBps", 0), 8000)
}

///|
fn sop_bearer_headers(
  token : String,
  lang~ : String = "zh-CN",
) -> Map[@http.CaseInsensitiveString, String] {
  let h : Map[@http.CaseInsensitiveString, String] = Map([])
  h[@http.CaseInsensitiveString("Authorization")] = "Bearer \{token}"
  h[@http.CaseInsensitiveString("Accept-Language")] = lang
  h
}

///|
fn sop_parse_obj(raw : String) -> Map[String, Json] {
  match (@json.parse(raw) catch { e => abort("Invalid JSON: \{e}\n\{raw}") }) {
    Object(m) => m
    _ => abort("Expected JSON object: \{raw}")
  }
}

///|
async test "federated unified-search: auth, empty term, RBAC/site visibility, pagination & bilingual tags" {
  let tmp = @fs.tmpdir(prefix="sop_search_test_")
  defer (@fs.rmdir(tmp, recursive=true, allow_missing=true) catch { _ => () })
  let sdir = "\{tmp}/public"
  let udir = "\{tmp}/uploads"
  @fs.mkdir(sdir, permission=0o755, recursive=true, allow_exist=true)
  @fs.mkdir(udir, permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file("\{sdir}/index.html", "<!doctype html><html><body>SOP</body></html>")

  let cfg : AppConfig = {
    db_path: "\{tmp}/sop.db",
    uploads_dir: udir,
    static_dir: sdir,
    dootask_server: "http://127.0.0.1:1",
    app_id: "sop",
    app_secret: "",
    admin_user_ids: [1001],
    owner_user_ids: [1001],
    publisher_user_ids: [1003],
    reviewer_user_ids: [1003],
    skip_seed: false,
    version: APP_VERSION,
    dev_bypass_auth: false,
  }
  let app = AppState::init(cfg)
  defer app.close()

  let ja_executor : AuthUser = {
    userid: 2001,
    nickname: "静安员工",
    email: "ja@qinghe.local",
    avatar: "",
    token: "ja-token",
    workspace_id: DEFAULT_WORKSPACE_ID,
    domain_id: "site-ja",
    is_admin: false,
    is_owner: false,
    is_publisher: false,
    is_reviewer: false,
    is_executor: true,
    active: true,
  }
  app.set_auth_hook(
    Some(fn(tok) {
      if tok == "owner-token" {
        Some(chen_lu())
      } else if tok == "exec-token" {
        Some(gu_ning())
      } else if tok == "ja-token" {
        Some(ja_executor)
      } else {
        None
      }
    }),
  )

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"), reuse_addr=true)
  defer srv.close()
  let base_url = "http://127.0.0.1:\{srv.addr.port()}"

  @async.with_task_group(group => {
    group.spawn_bg(no_wait=true, () => app.serve(srv))

    // 1. Unauthenticated -> 401
    let (r401, _) = @http.get("\{base_url}/api/unified-search?term=SOP")
    assert_eq(r401.code, 401)

    // 2. Empty term -> 200 empty list
    let (r_empty, b_empty) = @http.get(
      "\{base_url}/api/unified-search?term=",
      headers=sop_bearer_headers("owner-token"),
    )
    assert_eq(r_empty.code, 200)
    let o_empty = sop_parse_obj(b_empty.text())
    assert_eq(o_empty.get("isPaginated"), Some(Json::boolean(false)))
    assert_eq(o_empty.get("cursor"), Some(Json::null()))
    match o_empty.get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("expected empty array")
    }

    // 3. Draft visibility: SOP-HX-003 (draft) visible to owner (陈露), hidden from regular executor (顾宁)
    let (r_draft_owner, b_draft_owner) = @http.get(
      "\{base_url}/api/unified-search?term=SOP-HX-003",
      headers=sop_bearer_headers("owner-token", lang="en-US"),
    )
    assert_eq(r_draft_owner.code, 200)
    match sop_parse_obj(b_draft_owner.text()).get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 1)
        let s = arr[0].stringify()
        assert_true(s.contains("Draft"))
        assert_true(s.contains("\"procedure_id\":\"proc-hx-003\""))
        assert_true(s.contains("\"version_id\":\"ver-hx-003-v1\""))
      }
      _ => abort("owner should see draft SOP-HX-003")
    }

    let (r_draft_exec, b_draft_exec) = @http.get(
      "\{base_url}/api/unified-search?term=SOP-HX-003",
      headers=sop_bearer_headers("exec-token"),
    )
    assert_eq(r_draft_exec.code, 200)
    match sop_parse_obj(b_draft_exec.text()).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("regular executor must not see draft procedure")
    }

    // 4. Site-domain isolation: site-ja executor must NOT see site-hq procedures/runs
    let (r_ja, b_ja) = @http.get(
      "\{base_url}/api/unified-search?term=SOP-KD-001",
      headers=sop_bearer_headers("ja-token"),
    )
    assert_eq(r_ja.code, 200)
    match sop_parse_obj(b_ja.text()).get("entries") {
      Some(Array(arr)) => assert_eq(arr.length(), 0)
      _ => abort("site-ja executor must not see site-hq entities")
    }

    // 5. Executor in site-hq searching with `q=SOP-KD-001` finds procedure + runs, paginated via limit=2
    let (r_p1, b_p1) = @http.get(
      "\{base_url}/api/unified-search?q=SOP-KD-001&limit=2&cursor=0",
      headers=sop_bearer_headers("exec-token", lang="zh-CN"),
    )
    assert_eq(r_p1.code, 200)
    let o_p1 = sop_parse_obj(b_p1.text())
    assert_eq(o_p1.get("isPaginated"), Some(Json::boolean(true)))
    assert_eq(o_p1.get("cursor"), Some(Json::string("2")))
    match o_p1.get("entries") {
      Some(Array(arr)) => {
        assert_eq(arr.length(), 2)
        // First entry is procedure SOP-KD-001
        match arr[0] {
          Object(e0) => {
            assert_eq(json_str(e0, "id", ""), "proc-kd-001")
            assert_true(json_str(e0, "title", "").contains("SOP-KD-001"))
            match e0.get("open") {
              Some(Object(op)) => {
                assert_eq(op.get("key"), Some(Json::string("home")))
                match op.get("query") {
                  Some(Object(qm)) => {
                    assert_eq(qm.get("tab"), Some(Json::string("library")))
                    assert_eq(
                      qm.get("procedure_id"),
                      Some(Json::string("proc-kd-001")),
                    )
                    assert_eq(
                      qm.get("version_id"),
                      Some(Json::string("ver-kd-001-v2")),
                    )
                  }
                  _ => abort("missing open.query on procedure")
                }
              }
              _ => abort("missing open on procedure")
            }
            match e0.get("tags") {
              Some(Array(tags)) => {
                assert_true(tags.length() <= 3 && tags.length() >= 2)
                assert_true(Json::array(tags).stringify().contains("已生效"))
              }
              _ => abort("missing tags on procedure")
            }
          }
          _ => abort("e0 not object")
        }
        // Second entry is a run with open.query.run_id
        match arr[1] {
          Object(e1) => {
            match e1.get("open") {
              Some(Object(op)) => {
                assert_eq(op.get("key"), Some(Json::string("home")))
                match op.get("query") {
                  Some(Object(qm)) => {
                    assert_eq(qm.get("tab"), Some(Json::string("runs")))
                    assert_true(qm.get("run_id") is Some(String(_)))
                  }
                  _ => abort("missing open.query on run")
                }
              }
              _ => abort("missing open on run")
            }
            match e1.get("tags") {
              Some(Array(tags)) => {
                assert_true(tags.length() <= 3 && tags.length() >= 2)
                assert_true(Json::array(tags).stringify().contains("执行单"))
              }
              _ => abort("missing tags on run")
            }
          }
          _ => abort("e1 not object")
        }
      }
      _ => abort("expected 2 entries on page 1")
    }

    // 6. Bilingual English tags on run search
    let (r_en, b_en) = @http.get(
      "\{base_url}/api/unified-search?term=RUN-20261229-01",
      headers=sop_bearer_headers("exec-token", lang="en"),
    )
    assert_eq(r_en.code, 200)
    let raw_en = b_en.text()
    assert_true(raw_en.contains("\"Run\""))
    assert_true(raw_en.contains("\"Running\""))
  })
}
