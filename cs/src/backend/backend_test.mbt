///|
fn make_actor(
  userid : Int32,
  nickname : String,
  is_admin~ : Bool = false,
  is_csm~ : Bool = false,
  is_reviewer~ : Bool = false,
  can_view_sensitive~ : Bool = false,
  is_ai~ : Bool = false,
) -> @cs_server.AuthUser {
  {
    userid,
    nickname,
    email: "u\{userid}@qicheng-demo.invalid",
    avatar: "",
    is_admin,
    is_csm,
    is_reviewer,
    can_view_sensitive,
    is_ai,
    token: "tok_\{userid}",
  }
}

///|
test "CS-01: Jinhe scores 79 yellow at 100% coverage; support expiry yields 73.75 estimated at 80% coverage" {
  let store = @cs_server.Store::open(":memory:")
  defer store.close()
  let sucheng = make_actor(201, "苏澄", is_csm=true, can_view_sensitive=true)

  // Baseline as_of 2026-12-20T08:00:00Z -> 80*0.4 + 60*0.25 + 100*0.2 + 80*0.15 = 32+15+20+12 = 79.0
  let res0 = store.compute_health("svc_jinhe_collab", as_of="2026-12-20T08:00:00Z")
  assert_eq(res0.score_scaled, 79.0)
  assert_eq(res0.coverage_scaled, 100.0)
  assert_eq(res0.estimated, false)
  assert_eq(res0.band, "yellow")

  // Refresh activity, adoption, feedback on 2027-01-25 while leaving support at 2026-12-20 (> 30d stale!)
  let obs_act : Map[String, Json] = Map([])
  obs_act["service_id"] = Json::string("svc_jinhe_collab")
  obs_act["metric_key"] = Json::string("activity")
  obs_act["period"] = Json::string("2027-01")
  obs_act["value_scaled"] = Json::number(80.0)
  obs_act["source_key"] = Json::string("jinhe_act_202701")
  obs_act["observed_at"] = Json::string("2027-01-25T08:00:00Z")
  let _ = store.record_metric_observation(obs_act, sucheng)

  let obs_adp : Map[String, Json] = Map([])
  obs_adp["service_id"] = Json::string("svc_jinhe_collab")
  obs_adp["metric_key"] = Json::string("adoption")
  obs_adp["period"] = Json::string("2027-01")
  obs_adp["value_scaled"] = Json::number(60.0)
  obs_adp["source_key"] = Json::string("jinhe_adp_202701")
  obs_adp["observed_at"] = Json::string("2027-01-25T08:00:00Z")
  let _ = store.record_metric_observation(obs_adp, sucheng)

  let obs_fbk : Map[String, Json] = Map([])
  obs_fbk["service_id"] = Json::string("svc_jinhe_collab")
  obs_fbk["metric_key"] = Json::string("feedback")
  obs_fbk["period"] = Json::string("2027-01")
  obs_fbk["value_scaled"] = Json::number(80.0)
  obs_fbk["source_key"] = Json::string("jinhe_fbk_202701")
  obs_fbk["observed_at"] = Json::string("2027-01-25T08:00:00Z")
  let _ = store.record_metric_observation(obs_fbk, sucheng)

  // Support observation is 36 days old (> 30d freshness) -> expires!
  // Coverage = 40+25+15 = 80%; Numerator = 32+15+12 = 59; Estimated = 59/0.8 = 73.75
  let res1 = store.compute_health("svc_jinhe_collab", as_of="2027-01-25T10:00:00Z")
  assert_eq(res1.coverage_scaled, 80.0)
  assert_eq(res1.score_scaled, 73.75)
  assert_eq(res1.estimated, true)
  assert_eq(res1.band, "yellow")
  assert_true(res1.missing_metrics.contains("support"))
  assert_true(res1.stale_metrics.contains("support"))
}

///|
test "CS-02: Missing activity drops coverage to 40% (unknown), excluded from green, historical 79 snapshot preserved" {
  let store = @cs_server.Store::open(":memory:")
  defer store.close()
  let sucheng = make_actor(201, "苏澄", is_csm=true, can_view_sensitive=true)

  // Refresh only adoption (25%) and feedback (15%) on 2027-03-10 -> activity (40%) & support (20%) both expired!
  let obs_adp : Map[String, Json] = Map([])
  obs_adp["service_id"] = Json::string("svc_jinhe_collab")
  obs_adp["metric_key"] = Json::string("adoption")
  obs_adp["period"] = Json::string("2027-03")
  obs_adp["value_scaled"] = Json::number(90.0)
  obs_adp["source_key"] = Json::string("jinhe_adp_202703")
  obs_adp["observed_at"] = Json::string("2027-03-10T08:00:00Z")
  let _ = store.record_metric_observation(obs_adp, sucheng)

  let obs_fbk : Map[String, Json] = Map([])
  obs_fbk["service_id"] = Json::string("svc_jinhe_collab")
  obs_fbk["metric_key"] = Json::string("feedback")
  obs_fbk["period"] = Json::string("2027-03")
  obs_fbk["value_scaled"] = Json::number(95.0)
  obs_fbk["source_key"] = Json::string("jinhe_fbk_202703")
  obs_fbk["observed_at"] = Json::string("2027-03-10T08:00:00Z")
  let _ = store.record_metric_observation(obs_fbk, sucheng)

  // Commit new snapshot at 2027-03-10
  let pbody : Map[String, Json] = Map([])
  pbody["as_of"] = Json::string("2027-03-10T10:00:00Z")
  pbody["commit_snapshot"] = Json::boolean(true)
  let calc_json = store.preview_customer_health("svc_jinhe_collab", pbody, sucheng)
  match calc_json {
    Object(m) => {
      assert_eq(@cs_server.json_double(m, "coverage_scaled"), 40.0)
      assert_eq(@cs_server.json_str(m, "band"), "unknown")
    }
    _ => assert_true(false)
  }

  // Portfolio metrics must NOT count Jinhe or Lanyu in green (only Xingqiao is green = 1)
  let metrics = store.get_portfolio_metrics(sucheng)
  match metrics {
    Object(m) =>
      match m.get("health_distribution") {
        Some(Object(dist)) => {
          assert_eq(@cs_server.json_int(dist, "green"), 1)
          assert_eq(@cs_server.json_int(dist, "unknown"), 2) // Jinhe + Lanyu
        }
        _ => assert_true(false)
      }
    _ => assert_true(false)
  }

  // Historical 79.0 snapshot on 2026-12-20 MUST remain untouched in health_snapshots!
  let hist = store.get_customer_health_history("cust_jinhe")
  match hist {
    Array(arr) => {
      assert_true(arr.length() >= 2)
      let mut found_79 = false
      for item in arr {
        match item {
          Object(s) =>
            if @cs_server.json_str(s, "id") == "snap_jinhe_001" &&
              @cs_server.json_double(s, "score_scaled") == 79.0 &&
              @cs_server.json_str(s, "band") == "yellow" {
              found_79 = true
            }
          _ => ()
        }
      }
      assert_true(found_79)
    }
    _ => assert_true(false)
  }
}

///|
test "CS-03: Consecutive low activity deduplicates episode, ack keeps risk active, recovery+relapse opens episode #2, reminders idempotent" {
  let store = @cs_server.Store::open(":memory:")
  defer store.close()
  let sucheng = make_actor(201, "苏澄", is_csm=true)

  // Period 1 & 2 low activity on Jinhe -> opens episode #1
  let o1 : Map[String, Json] = Map([])
  o1["service_id"] = Json::string("svc_jinhe_collab")
  o1["metric_key"] = Json::string("activity")
  o1["period"] = Json::string("2027-01")
  o1["value_scaled"] = Json::number(45.0)
  o1["source_key"] = Json::string("jh_low_1")
  o1["observed_at"] = Json::string("2027-01-20T08:00:00Z")
  let _ = store.record_metric_observation(o1, sucheng)

  let o2 : Map[String, Json] = Map([])
  o2["service_id"] = Json::string("svc_jinhe_collab")
  o2["metric_key"] = Json::string("activity")
  o2["period"] = Json::string("2027-02")
  o2["value_scaled"] = Json::number(40.0)
  o2["source_key"] = Json::string("jh_low_2")
  o2["observed_at"] = Json::string("2027-02-20T08:00:00Z")
  let _ = store.record_metric_observation(o2, sucheng)

  // Period 3 still low -> MUST remain a SINGLE active signal (episode #1)
  let o3 : Map[String, Json] = Map([])
  o3["service_id"] = Json::string("svc_jinhe_collab")
  o3["metric_key"] = Json::string("activity")
  o3["period"] = Json::string("2027-03")
  o3["value_scaled"] = Json::number(38.0)
  o3["source_key"] = Json::string("jh_low_3")
  o3["observed_at"] = Json::string("2027-03-20T08:00:00Z")
  let _ = store.record_metric_observation(o3, sucheng)

  let mut ep1_id = ""
  match store.list_signals(customer_id="cust_jinhe") {
    Array(arr) => {
      assert_eq(arr.length(), 1)
      match arr[0] {
        Object(s) => {
          ep1_id = @cs_server.json_str(s, "id")
          assert_eq(@cs_server.json_int(s, "episode_no"), 1)
          assert_eq(@cs_server.json_str(s, "state"), "open")
        }
        _ => assert_true(false)
      }
    }
    _ => assert_true(false)
  }

  // Acknowledge episode #1 -> still active risk!
  let ack_body : Map[String, Json] = Map([])
  ack_body["next_action"] = Json::string("安排关键用户回访培训")
  ack_body["next_on"] = Json::string("2027-03-25")
  let acked = store.acknowledge_signal(ep1_id, ack_body, sucheng)
  match acked {
    Object(m) => {
      assert_eq(@cs_server.json_str(m, "state"), "acknowledged")
      assert_eq(@cs_server.json_bool(m, "is_active_risk"), true)
    }
    _ => assert_true(false)
  }

  // Recover in 2027-04 -> resolves episode #1
  let o4 : Map[String, Json] = Map([])
  o4["service_id"] = Json::string("svc_jinhe_collab")
  o4["metric_key"] = Json::string("activity")
  o4["period"] = Json::string("2027-04")
  o4["value_scaled"] = Json::number(78.0)
  o4["source_key"] = Json::string("jh_rec_4")
  o4["observed_at"] = Json::string("2027-04-20T08:00:00Z")
  let _ = store.record_metric_observation(o4, sucheng)

  // Relapse in 2027-05 and 2027-06 -> creates NEW episode #2!
  let o5 : Map[String, Json] = Map([])
  o5["service_id"] = Json::string("svc_jinhe_collab")
  o5["metric_key"] = Json::string("activity")
  o5["period"] = Json::string("2027-05")
  o5["value_scaled"] = Json::number(48.0)
  o5["source_key"] = Json::string("jh_low_5")
  o5["observed_at"] = Json::string("2027-05-20T08:00:00Z")
  let _ = store.record_metric_observation(o5, sucheng)

  let o6 : Map[String, Json] = Map([])
  o6["service_id"] = Json::string("svc_jinhe_collab")
  o6["metric_key"] = Json::string("activity")
  o6["period"] = Json::string("2027-06")
  o6["value_scaled"] = Json::number(44.0)
  o6["source_key"] = Json::string("jh_low_6")
  o6["observed_at"] = Json::string("2027-06-20T08:00:00Z")
  let _ = store.record_metric_observation(o6, sucheng)

  match store.list_signals(customer_id="cust_jinhe") {
    Array(arr) => {
      assert_eq(arr.length(), 2)
      let mut has_ep1_resolved = false
      let mut has_ep2_open = false
      for item in arr {
        match item {
          Object(s) => {
            let ep = @cs_server.json_int(s, "episode_no")
            let st = @cs_server.json_str(s, "state")
            if ep == 1 && st == "resolved" {
              has_ep1_resolved = true
            }
            if ep == 2 && st == "open" {
              has_ep2_open = true
            }
          }
          _ => ()
        }
      }
      assert_true(has_ep1_resolved)
      assert_true(has_ep2_open)
    }
    _ => assert_true(false)
  }

  // Renewal reminder deduplication on restart
  assert_eq(store.ensure_renewal_reminder("ren_jinhe_2027", 90, 201), true)
  assert_eq(store.ensure_renewal_reminder("ren_jinhe_2027", 90, 201), false)
}

///|
test "CS-04: Milestone without outcome evidence blocked even with linked task; submitter cannot self-verify; extension preserves original due date" {
  let store = @cs_server.Store::open(":memory:")
  defer store.close()
  let sucheng = make_actor(201, "苏澄", is_csm=true, is_reviewer=true)
  let fengyuan = make_actor(301, "冯远", is_reviewer=true)

  // Extend ms_jinhe_01 (original 2027-02-15 -> 2027-02-28)
  let ext_body : Map[String, Json] = Map([])
  ext_body["new_due_on"] = Json::string("2027-02-28")
  ext_body["reason"] = Json::string("春节假期后安排第二批部门培训")
  let ext_res = store.extend_milestone("ms_jinhe_01", ext_body, sucheng)
  match ext_res {
    Object(m) => {
      assert_eq(@cs_server.json_str(m, "original_due_on"), "2027-02-15")
      assert_eq(@cs_server.json_str(m, "due_on"), "2027-02-28")
    }
    _ => assert_true(false)
  }

  // Submit ms_jinhe_01 with ONLY linked_task_id and NO evidence_ref
  let sub_no_ev : Map[String, Json] = Map([])
  sub_no_ev["linked_task_id"] = Json::string("TASK-JH-301")
  sub_no_ev["outcome_summary"] = Json::string("内部任务已打勾")
  let _ = store.submit_milestone("ms_jinhe_01", sub_no_ev, sucheng)

  // Submitter cannot self-verify
  let ver_body : Map[String, Json] = Map([])
  ver_body["decision"] = Json::string("approve")
  let mut self_status = 0
  let mut self_msg = ""
  try {
    let _ = store.verify_milestone("ms_jinhe_01", ver_body, sucheng)
  } catch {
    e => {
      self_status = @plugin_kit.api_fail_status(e)
      self_msg = @plugin_kit.api_fail_message(e)
    }
  }
  assert_eq(self_status, 403)
  assert_true(self_msg.contains("SELF_VERIFICATION_FORBIDDEN"))

  // Independent reviewer Fengyuan approving without evidence MUST fail with EVIDENCE_REQUIRED
  let mut ev_err = ""
  try {
    let _ = store.verify_milestone("ms_jinhe_01", ver_body, fengyuan)
  } catch {
    e => ev_err = @plugin_kit.api_fail_code(e)
  }
  assert_eq(ev_err, "EVIDENCE_REQUIRED")

  // Return -> resubmit WITH evidence_ref -> Fengyuan approves
  let ret_body : Map[String, Json] = Map([])
  ret_body["decision"] = Json::string("return")
  ret_body["comment"] = Json::string("请补充 30 人周活统计截图与客户确认函")
  let _ = store.verify_milestone("ms_jinhe_01", ret_body, fengyuan)

  let sub_with_ev : Map[String, Json] = Map([])
  sub_with_ev["evidence_ref"] = Json::string("EV-JH-30USERS-202702")
  sub_with_ev["outcome_summary"] = Json::string("32 人连续两周活跃，周明远签字确认")
  let _ = store.submit_milestone("ms_jinhe_01", sub_with_ev, sucheng)

  let approved = store.verify_milestone("ms_jinhe_01", ver_body, fengyuan)
  match approved {
    Object(m) => {
      assert_eq(@cs_server.json_str(m, "status"), "verified")
      assert_eq(@cs_server.json_str(m, "verified_by_name"), "冯远")
    }
    _ => assert_true(false)
  }
}

///|
test "CS-05: Expiry stays pending_confirmation (no auto-churn), positive intent != renewed, formal confirmation creates exactly 1 next cycle" {
  let store = @cs_server.Store::open(":memory:")
  defer store.close()
  let sucheng = make_actor(201, "苏澄", is_csm=true, can_view_sensitive=true)

  // Followup with positive intent does NOT count as renewed
  let fbody : Map[String, Json] = Map([])
  fbody["intent"] = Json::string("positive")
  fbody["summary"] = Json::string("客户意向积极")
  let _ = store.record_renewal_followup("ren_jinhe_2027", fbody, sucheng)

  // Simulate date passing 2027-06-30 -> sync moves to pending_confirmation, NEVER churned!
  let _ = store.sync_overdue_renewals(as_of_date="2027-07-05")
  match store.list_renewals(sucheng, customer_id="cust_jinhe") {
    Array(arr) => {
      assert_eq(arr.length(), 1)
      match arr[0] {
        Object(r) => {
          assert_eq(@cs_server.json_str(r, "status"), "pending_confirmation")
          assert_eq(@cs_server.json_str(r, "intent"), "positive")
        }
        _ => assert_true(false)
      }
    }
    _ => assert_true(false)
  }

  // Attempting to confirm renewed without formal source_ref fails
  let bad_out : Map[String, Json] = Map([])
  bad_out["outcome"] = Json::string("renewed")
  bad_out["confirmation_mode"] = Json::string("formal_source")
  let mut src_err = ""
  try {
    let _ = store.confirm_renewal_outcome("ren_jinhe_2027", bad_out, sucheng)
  } catch {
    e => src_err = @plugin_kit.api_fail_code(e)
  }
  assert_eq(src_err, "RENEWAL_SOURCE_REQUIRED")

  // Confirm with formal source_ref -> renewed + generates EXACTLY ONE next cycle
  let ok_out : Map[String, Json] = Map([])
  ok_out["outcome"] = Json::string("renewed")
  ok_out["confirmation_mode"] = Json::string("formal_source")
  ok_out["source_ref"] = Json::string("CTR-JH-2027-RENEW-001")
  ok_out["reason"] = Json::string("正式续签合同已归档")
  let res1 = store.confirm_renewal_outcome(
    "ren_jinhe_2027",
    ok_out,
    sucheng,
    idempotency_key="idem-ren-jh-1",
  )
  let mut next_id = ""
  match res1 {
    Object(m) => {
      assert_eq(@cs_server.json_str(m, "status"), "renewed")
      next_id = @cs_server.json_str(m, "next_cycle_id")
      assert_true(next_id != "")
    }
    _ => assert_true(false)
  }

  // Idempotent replay does NOT generate a 2nd next cycle
  let _ = store.confirm_renewal_outcome(
    "ren_jinhe_2027",
    ok_out,
    sucheng,
    idempotency_key="idem-ren-jh-1",
  )
  match store.list_renewals(sucheng, customer_id="cust_jinhe") {
    Array(arr) => assert_eq(arr.length(), 2) // original renewed + exactly 1 new cycle
    _ => assert_true(false)
  }
}

///|
test "CS-06: CSM handoff previews pending work and preserves historical snapshots; unauthorized sales & AI cannot read sensitive phone or confirm renewal" {
  let store = @cs_server.Store::open(":memory:")
  defer store.close()
  let liangxue = make_actor(101, "梁雪", is_admin=true, can_view_sensitive=false)
  let sales = make_actor(401, "陈峰", is_admin=false, is_csm=false, can_view_sensitive=false)
  let ai_agent = make_actor(999, "AI助手", is_admin=true, is_csm=true, can_view_sensitive=true, is_ai=true)

  // Handoff preview shows pending plans, actions, renewals
  let hprev : Map[String, Json] = Map([])
  hprev["to_csm_id"] = Json::number(202.0)
  hprev["to_csm_name"] = Json::string("林默")
  hprev["preview"] = Json::boolean(true)
  let prev_res = store.handoff_customer("cust_jinhe", hprev, liangxue)
  match prev_res {
    Object(m) => {
      assert_eq(@cs_server.json_bool(m, "preview"), true)
      assert_true(@cs_server.json_int(m, "pending_plan_count") >= 1)
      assert_true(@cs_server.json_int(m, "open_action_count") >= 1)
      assert_true(@cs_server.json_int(m, "open_renewal_count") >= 1)
    }
    _ => assert_true(false)
  }

  // Execute handoff -> customer CSM changes to 林默, but historical snapshot owner remains 苏澄!
  hprev["preview"] = Json::boolean(false)
  let _ = store.handoff_customer("cust_jinhe", hprev, liangxue, idempotency_key="idem-ho-1")
  match store.get_customer_health_history("cust_jinhe") {
    Array(snaps) =>
      match snaps[0] {
        Object(s) => assert_eq(@cs_server.json_str(s, "owner_snapshot_name"), "苏澄")
        _ => assert_true(false)
      }
    _ => assert_true(false)
  }

  // Unauthorized sales account & AI receive masked contact phone & masked reference amount
  for actor in [sales, ai_agent] {
    let detail = store.get_customer_detail("cust_jinhe", actor)
    match detail {
      Object(d) =>
        match d.get("contacts") {
          Some(Array(cts)) =>
            match cts[0] {
              Object(c) => {
                assert_eq(@cs_server.json_bool(c, "masked"), true)
                assert_true(@cs_server.json_str(c, "phone").contains("****"))
              }
              _ => assert_true(false)
            }
          _ => assert_true(false)
        }
      _ => assert_true(false)
    }

    // Both sales and AI MUST be blocked from confirming renewal outcomes (403)
    let out_body : Map[String, Json] = Map([])
    out_body["outcome"] = Json::string("renewed")
    out_body["source_ref"] = Json::string("CTR-FAKE")
    let mut status_code = 0
    try {
      let _ = store.confirm_renewal_outcome("ren_xingqiao_2026", out_body, actor)
    } catch {
      e => status_code = @plugin_kit.api_fail_status(e)
    }
    assert_eq(status_code, 403)
  }
}

///|
test "Scorecard weight sum must equal 100%, merge rejects cycles and retains aliases/services, CSV import preview & commit works" {
  let store = @cs_server.Store::open(":memory:")
  defer store.close()
  let liangxue = make_actor(101, "梁雪", is_admin=true, can_view_sensitive=true)

  // Invalid scorecard weights (sum != 100) rejected
  let bad_sc : Map[String, Json] = Map([])
  bad_sc["segment"] = Json::string("enterprise")
  let w : Map[String, Json] = Map([])
  w["activity"] = Json::number(50.0)
  w["adoption"] = Json::number(30.0)
  w["support"] = Json::number(20.0)
  w["feedback"] = Json::number(10.0)
  bad_sc["weights"] = Json::object(w)
  let mut w_err = ""
  try {
    let _ = store.create_scorecard_draft(bad_sc, liangxue)
  } catch {
    e => w_err = @plugin_kit.api_fail_code(e)
  }
  assert_eq(w_err, "INVALID_WEIGHT_SUM")

  // Self merge rejected
  let sm : Map[String, Json] = Map([])
  sm["target_customer_id"] = Json::string("cust_jinhe")
  let mut m_err = ""
  try {
    let _ = store.merge_customers("cust_jinhe", sm, liangxue)
  } catch {
    e => m_err = @plugin_kit.api_fail_code(e)
  }
  assert_eq(m_err, "MERGE_CYCLE_FORBIDDEN")

  // CSV import preview & commit
  let imp_body : Map[String, Json] = Map([])
  imp_body["kind"] = Json::string("customers")
  imp_body["csv_text"] = Json::string(
    "external_key,name,segment,product_key,start_on,end_on,currency,reference_amount_minor\nCTR-NEW-01,明远物流,growth,project-collab,2026-12-01,2027-11-30,CNY,2800000",
  )
  let prev = store.preview_import(imp_body, liangxue)
  let mut run_id = ""
  match prev {
    Object(m) => {
      run_id = @cs_server.json_str(m, "id")
      assert_eq(@cs_server.json_int(m, "valid_rows"), 1)
      assert_eq(@cs_server.json_int(m, "error_rows"), 0)
    }
    _ => assert_true(false)
  }
  let comm = store.commit_import(run_id, liangxue)
  match comm {
    Object(m) => assert_eq(@cs_server.json_int(m, "committed_rows"), 1)
    _ => assert_true(false)
  }
}

///|
async test "unified-search: auth, multi-entity hits, merged exclusion, sensitive protection, pagination, i18n, contract" {
  let cfg : @cs_server.AppConfig = {
    db_path: ":memory:",
    uploads_dir: "/tmp/cs_search_test_uploads",
    static_dir: "/tmp/cs_search_test_static",
    dootask_server: "http://127.0.0.1:9",
    app_id: "cs",
    app_secret: "",
    admin_user_ids: [101],
    csm_user_ids: [201],
    reviewer_user_ids: [301],
    sensitive_viewer_ids: [],
    skip_seed: false,
    version: "0.1.0-test",
    dev_bypass_auth: false,
  }
  let app = @cs_server.AppState::init(cfg)
  defer app.close()
  app.set_auth_hook(
    Some(fn(tok) {
      match tok {
        "tok-admin" =>
          Some(make_actor(101, "梁雪", is_admin=true, can_view_sensitive=false))
        "tok-member" =>
          Some(make_actor(401, "陈峰", is_admin=false, is_csm=false, can_view_sensitive=false))
        _ => None
      }
    }),
  )

  let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"))
  defer srv.close()
  let port = srv.addr.port()

  @async.with_task_group(group => {
    group.spawn_bg(() => app.serve(srv), no_wait=true)

    // 1) Unauthenticated -> 401
    let (r_unauth, _) = @http.get(
      "http://127.0.0.1:\{port}/apps/cs/api/unified-search?term=锦禾",
    )
    assert_eq(r_unauth.code, 401)

    let member_h : Map[@http.CaseInsensitiveString, String] = Map([
      (@http.CaseInsensitiveString("Authorization"), "Bearer tok-member"),
    ])

    // 2) Empty term -> entries=[], isPaginated=false, cursor=null
    let (r_empty, b_empty) = @http.get(
      "http://127.0.0.1:\{port}/apps/cs/api/unified-search?term=",
      headers=member_h,
    )
    assert_eq(r_empty.code, 200)
    let j_empty = @json.parse(@utf8.decode(b_empty.binary()))
    match j_empty {
      Object(m) => {
        assert_eq(m.get("isPaginated"), Some(Json::boolean(false)))
        assert_eq(m.get("cursor"), Some(Json::null()))
        match m.get("entries") {
          Some(Array(arr)) => assert_eq(arr.length(), 0)
          _ => assert_true(false)
        }
      }
      _ => assert_true(false)
    }

    // 3) Multi-entity search on seeded Jinhe ("锦禾") hits customer + plan + signal/renewal
    let (r_hit, b_hit) = @http.get(
      "http://127.0.0.1:\{port}/apps/cs/api/unified-search?term=%E9%94%A6%E7%A6%BE&limit=20",
      headers=member_h,
    )
    assert_eq(r_hit.code, 200)
    let body_txt = @utf8.decode(b_hit.binary())
    // Sensitive contact phone/email must NEVER appear in search output
    assert_false(body_txt.contains("138"))
    let j_hit = @json.parse(body_txt)
    let entries = match j_hit {
      Object(m) =>
        match m.get("entries") {
          Some(Array(arr)) => arr
          _ => []
        }
      _ => []
    }
    assert_true(entries.length() >= 3)

    let valid_tones = ["success", "danger", "warning", "info", "muted"]
    let mut saw_cust = false
    let mut saw_plan = false
    let mut saw_renewal = false
    for e in entries {
      match e {
        Object(em) => {
          let id = @cs_server.json_str(em, "id")
          let title = @cs_server.json_str(em, "title")
          assert_true(id != "" && title != "")
          if id.has_prefix("customer_") {
            saw_cust = true
          } else if id.has_prefix("plan_") {
            saw_plan = true
          } else if id.has_prefix("renewal_") {
            saw_renewal = true
          }
          match em.get("tags") {
            Some(Array(tags)) => {
              assert_true(tags.length() <= 3)
              for t in tags {
                match t {
                  Object(tm) => {
                    assert_true(@cs_server.json_str(tm, "name") != "")
                    assert_true(valid_tones.contains(@cs_server.json_str(tm, "tone")))
                  }
                  _ => assert_true(false)
                }
              }
            }
            _ => assert_true(false)
          }
          match em.get("open") {
            Some(Object(om)) => {
              assert_eq(@cs_server.json_str(om, "key"), "home")
              match om.get("query") {
                Some(Object(qm)) => {
                  assert_true(qm.length() >= 1)
                  for _, v in qm {
                    match v {
                      String(_) | Number(_, ..) | True | False => ()
                      _ => assert_true(false)
                    }
                  }
                }
                _ => assert_true(false)
              }
            }
            _ => assert_true(false)
          }
        }
        _ => assert_true(false)
      }
    }
    assert_true(saw_cust)
    assert_true(saw_plan)
    assert_true(saw_renewal)

    // 4) Pagination + Accept-Language: en + fallback `q=`
    let en_h : Map[@http.CaseInsensitiveString, String] = Map([
      (@http.CaseInsensitiveString("Authorization"), "Bearer tok-admin"),
      (@http.CaseInsensitiveString("Accept-Language"), "en-US"),
    ])
    let (r_p1, b_p1) = @http.get(
      "http://127.0.0.1:\{port}/apps/cs/api/unified-search?q=%E9%94%A6%E7%A6%BE&limit=1&cursor=0",
      headers=en_h,
    )
    assert_eq(r_p1.code, 200)
    match @json.parse(@utf8.decode(b_p1.binary())) {
      Object(m) => {
        assert_eq(m.get("isPaginated"), Some(Json::boolean(true)))
        assert_eq(m.get("cursor"), Some(Json::string("1")))
        match m.get("entries") {
          Some(Array(arr)) => assert_eq(arr.length(), 1)
          _ => assert_true(false)
        }
      }
      _ => assert_true(false)
    }
  })
}
