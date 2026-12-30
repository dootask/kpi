///|
/// Backend unit tests for One-on-One, explicitly verifying:
/// 1. Strict two-party privacy isolation: third parties — EVEN system admins — get 403 Forbidden
///    on all pair, session, agenda, action item, private note, pulse check-in, and growth record APIs.
/// 2. Mutual invisibility of Private Notes: manager and reportee CANNOT see or overwrite each other's
///    private notes.
/// 3. Automatic rollover of open Action Items into new sessions (with origin date & rollover count)
///    and persistent task conversion badge.
/// 4. Per-user first-visit seeding controlled by skip_seed.
/// 5. Built-in & custom template isolation.

///|
fn mk_user(
  uid : Int32,
  name : String,
  is_admin~ : Bool = false,
) -> @one_on_one_server.AuthUser {
  {
    userid: uid,
    nickname: name,
    email: "u\{uid}@example.com",
    avatar: "",
    is_admin,
    token: "tok_\{uid}",
  }
}

///|
fn assert_forbidden(res : Result[Unit, @plugin_kit.ApiFail]) -> Unit raise {
  match res {
    Err(@plugin_kit.Forbidden(_)) => ()
    Err(other) =>
      fail(
        "Expected Forbidden (403), got \{@plugin_kit.api_fail_status(other)}: \{@plugin_kit.api_fail_message(other)}",
      )
    Ok(_) => fail("Expected Forbidden (403), but operation succeeded!")
  }
}

///|
test "privacy: third party AND system admin strictly receive 403 Forbidden on all pair & session endpoints" {
  let store = @one_on_one_server.Store::open(":memory:")
  defer store.close()

  let manager = mk_user(101, "张主管")
  let reportee = mk_user(102, "李成员")
  let outsider = mk_user(103, "王路人")
  let sys_admin = mk_user(1, "系统管理员", is_admin=true)

  let p_body : Map[String, Json] = Map([])
  p_body["partnerId"] = Json::number(102.0)
  p_body["partnerName"] = Json::string("李成员")
  p_body["myRole"] = Json::string("manager")
  p_body["cadence"] = Json::string("weekly")
  let pair_summary = store.create_pair(p_body, manager)
  let pair_id = pair_summary.pair.id

  let s_body : Map[String, Json] = Map([])
  s_body["sessionDate"] = Json::string("2026-12-20")
  s_body["title"] = Json::string("周度 1-on-1")
  let (ses, _) = store.create_session(pair_id, s_body, manager)

  let ag_body : Map[String, Json] = Map([])
  ag_body["title"] = Json::string("季度目标对齐")
  let agenda = store.create_agenda_item(ses.id, ag_body, reportee)

  let act_body : Map[String, Json] = Map([])
  act_body["title"] = Json::string("整理技术方案文档")
  act_body["ownerId"] = Json::number(102.0)
  let action = store.create_action_item(ses.id, act_body, manager)

  let grw_body : Map[String, Json] = Map([])
  grw_body["title"] = Json::string("独立交付核心版本")
  grw_body["category"] = Json::string("milestone")
  let growth = store.create_growth_record(pair_id, grw_body, manager)

  let _ = store.upsert_my_private_note(ses.id, "主管机密备忘", manager)
  let pls_body : Map[String, Json] = Map([])
  pls_body["moodScore"] = Json::number(4.0)
  pls_body["workloadLevel"] = Json::string("balanced")
  let _ = store.upsert_pulse_checkin(ses.id, pls_body, reportee)

  for intruder in [outsider, sys_admin] {
    assert_eq(store.list_pairs_for_user(intruder).length(), 0)
    assert_eq(store.list_my_actions(intruder).length(), 0)

    assert_forbidden(try { let _ = store.get_pair_for_user(pair_id, intruder); Ok(()) } catch { e => Err(e) })
    assert_forbidden(try { let _ = store.update_pair(pair_id, Map([]), intruder); Ok(()) } catch { e => Err(e) })
    assert_forbidden(try { store.delete_pair(pair_id, intruder); Ok(()) } catch { e => Err(e) })

    assert_forbidden(try { let _ = store.list_sessions_for_pair(pair_id, intruder); Ok(()) } catch { e => Err(e) })
    assert_forbidden(try { let _ = store.create_session(pair_id, Map([]), intruder); Ok(()) } catch { e => Err(e) })
    assert_forbidden(try { let _ = store.get_session_detail_payload(ses.id, intruder); Ok(()) } catch { e => Err(e) })
    assert_forbidden(try { let _ = store.update_session(ses.id, Map([]), intruder); Ok(()) } catch { e => Err(e) })
    assert_forbidden(try { store.delete_session(ses.id, intruder); Ok(()) } catch { e => Err(e) })

    assert_forbidden(try { let _ = store.create_agenda_item(ses.id, ag_body, intruder); Ok(()) } catch { e => Err(e) })
    assert_forbidden(try { let _ = store.update_agenda_item(agenda.id, Map([]), intruder); Ok(()) } catch { e => Err(e) })
    assert_forbidden(try { store.delete_agenda_item(agenda.id, intruder); Ok(()) } catch { e => Err(e) })

    assert_forbidden(try { let _ = store.create_action_item(ses.id, act_body, intruder); Ok(()) } catch { e => Err(e) })
    assert_forbidden(try { let _ = store.update_action_item(action.id, Map([]), intruder); Ok(()) } catch { e => Err(e) })
    assert_forbidden(try { let _ = store.mark_action_task_converted(action.id, "t", intruder); Ok(()) } catch { e => Err(e) })
    assert_forbidden(try { store.delete_action_item(action.id, intruder); Ok(()) } catch { e => Err(e) })

    assert_forbidden(try { let _ = store.get_my_private_note(ses.id, intruder); Ok(()) } catch { e => Err(e) })
    assert_forbidden(try { let _ = store.upsert_my_private_note(ses.id, "hack", intruder); Ok(()) } catch { e => Err(e) })

    assert_forbidden(try { let _ = store.upsert_pulse_checkin(ses.id, pls_body, intruder); Ok(()) } catch { e => Err(e) })
    assert_forbidden(try { let _ = store.get_pulse_trend_for_pair(pair_id, intruder); Ok(()) } catch { e => Err(e) })

    assert_forbidden(try { let _ = store.list_growth_records_for_pair(pair_id, intruder); Ok(()) } catch { e => Err(e) })
    assert_forbidden(try { let _ = store.create_growth_record(pair_id, grw_body, intruder); Ok(()) } catch { e => Err(e) })
    assert_forbidden(try { let _ = store.update_growth_record(growth.id, Map([]), intruder); Ok(()) } catch { e => Err(e) })
    assert_forbidden(try { store.delete_growth_record(growth.id, intruder); Ok(()) } catch { e => Err(e) })
  }

  assert_forbidden(try { store.delete_agenda_item(agenda.id, manager); Ok(()) } catch { e => Err(e) })
  store.delete_agenda_item(agenda.id, reportee)
}

///|
test "privacy: manager and reportee private notes are completely mutually invisible" {
  let store = @one_on_one_server.Store::open(":memory:")
  defer store.close()

  let manager = mk_user(201, "陈主管")
  let reportee = mk_user(202, "赵成员")

  let p_body : Map[String, Json] = Map([])
  p_body["partnerId"] = Json::number(202.0)
  p_body["partnerName"] = Json::string("赵成员")
  p_body["myRole"] = Json::string("manager")
  let pair = store.create_pair(p_body, manager)

  let (ses, _) = store.create_session(pair.pair.id, Map([]), manager)

  let mgr_saved = store.upsert_my_private_note(
    ses.id,
    "MANAGER_ONLY_SECRET_NOTE",
    manager,
  )
  assert_eq(mgr_saved.author_id, 201)

  let (_, _, _, _, _, mem_note_before) = store.get_session_detail_payload(
    ses.id,
    reportee,
  )
  assert_true(mem_note_before is None)
  assert_true(store.get_my_private_note(ses.id, reportee) is None)

  let mem_saved = store.upsert_my_private_note(
    ses.id,
    "MEMBER_ONLY_SECRET_NOTE",
    reportee,
  )
  assert_eq(mem_saved.author_id, 202)

  let (_, _, _, _, _, mgr_read) = store.get_session_detail_payload(
    ses.id,
    manager,
  )
  let (_, _, _, _, _, mem_read) = store.get_session_detail_payload(
    ses.id,
    reportee,
  )
  match mgr_read {
    Some(n) => {
      assert_eq(n.author_id, 201)
      assert_eq(n.content, "MANAGER_ONLY_SECRET_NOTE")
    }
    None => fail("Manager private note missing")
  }
  match mem_read {
    Some(n) => {
      assert_eq(n.author_id, 202)
      assert_eq(n.content, "MEMBER_ONLY_SECRET_NOTE")
    }
    None => fail("Reportee private note missing")
  }
}

///|
test "workflow: automatic open action item rollover across sessions and task conversion" {
  let store = @one_on_one_server.Store::open(":memory:")
  defer store.close()

  let manager = mk_user(301, "吴主管")
  let reportee = mk_user(302, "孙成员")

  let p_body : Map[String, Json] = Map([])
  p_body["partnerId"] = Json::number(302.0)
  p_body["partnerName"] = Json::string("孙成员")
  p_body["myRole"] = Json::string("manager")
  let pair = store.create_pair(p_body, manager)

  let s1_body : Map[String, Json] = Map([])
  s1_body["sessionDate"] = Json::string("2026-12-01")
  s1_body["title"] = Json::string("第 1 场谈话")
  let (s1, rolled1) = store.create_session(pair.pair.id, s1_body, manager)
  assert_eq(rolled1, 0)

  let a1_body : Map[String, Json] = Map([])
  a1_body["title"] = Json::string("完善告警自动化脚本")
  a1_body["ownerId"] = Json::number(302.0)
  let _ = store.create_action_item(s1.id, a1_body, manager)

  let a2_body : Map[String, Json] = Map([])
  a2_body["title"] = Json::string("更新团队值班表")
  a2_body["ownerId"] = Json::number(301.0)
  let a2 = store.create_action_item(s1.id, a2_body, manager)
  let done_patch : Map[String, Json] = Map([])
  done_patch["status"] = Json::string("done")
  let _ = store.update_action_item(a2.id, done_patch, manager)

  let s2_body : Map[String, Json] = Map([])
  s2_body["sessionDate"] = Json::string("2026-12-08")
  s2_body["title"] = Json::string("第 2 场谈话")
  let (s2, rolled2) = store.create_session(pair.pair.id, s2_body, manager)
  assert_eq(rolled2, 1)

  let s2_actions = store.list_actions_raw(s2.id)
  assert_eq(s2_actions.length(), 1)
  assert_eq(s2_actions[0].title, "完善告警自动化脚本")
  assert_eq(s2_actions[0].rolled_from_session_id, s1.id)
  assert_eq(s2_actions[0].rolled_from_date, "2026-12-01")
  assert_eq(s2_actions[0].rollover_count, 1)

  let s3_body : Map[String, Json] = Map([])
  s3_body["sessionDate"] = Json::string("2026-12-15")
  let (s3, rolled3) = store.create_session(pair.pair.id, s3_body, reportee)
  assert_eq(rolled3, 1)
  let s3_actions = store.list_actions_raw(s3.id)
  assert_eq(s3_actions.length(), 1)
  assert_eq(s3_actions[0].rolled_from_date, "2026-12-01")
  assert_eq(s3_actions[0].rollover_count, 2)

  let kpi = store.get_dashboard_kpi(manager)
  assert_eq(kpi.open_action_count, 1)
  assert_eq(kpi.rolled_action_count, 1)

  let converted = store.mark_action_task_converted(
    s3_actions[0].id,
    "完善告警自动化脚本",
    reportee,
  )
  assert_eq(converted.task_converted, true)
  assert_eq(converted.task_title, "完善告警自动化脚本")
  assert_true(converted.task_converted_at != "")
}

///|
test "seeding & templates: per-user seed isolation, skip_seed, and custom template 403" {
  let store = @one_on_one_server.Store::open(":memory:")
  defer store.close()

  let u1 = mk_user(501, "测试主管")
  let u2 = mk_user(502, "测试成员")
  let admin = mk_user(1, "系统管理员", is_admin=true)

  let builtins = store.list_templates_for_user(u1)
  assert_eq(builtins.length(), 4)

  store.ensure_user_seeded(u2, true)
  assert_eq(store.list_pairs_for_user(u2).length(), 0)

  store.ensure_user_seeded(u1, false)
  let u1_pairs = store.list_pairs_for_user(u1)
  assert_eq(u1_pairs.length(), 3)
  let kpi = store.get_dashboard_kpi(u1)
  assert_eq(kpi.as_manager_count, 2)
  assert_eq(kpi.as_member_count, 1)
  assert_true(kpi.rolled_action_count >= 2)

  // Find the healthy manager pair (林致远) that holds u1's seeded private note
  let mut mgr_pair = u1_pairs[0]
  for p in u1_pairs {
    if p.partner_name == "林致远" {
      mgr_pair = p
      break
    }
  }
  let (_, _, _, _, _, u1_note) = store.get_session_detail_payload(
    mgr_pair.latest_session_id,
    u1,
  )
  match u1_note {
    Some(n) => {
      assert_eq(n.author_id, 501)
      assert_true(!n.content.contains("CONFIDENTIAL_PARTNER_NOTE"))
    }
    None => fail("Expected u1's own seeded private note")
  }

  // Verify pre-meeting async check-in and at-risk team health sample were backfilled
  let chk = store.get_session_checkin_for_user(mgr_pair.latest_session_id, u1)
  assert_true(chk.submitted_at != "")
  assert_true(chk.synced_agenda_ids.length() >= 3)
  let th = store.get_team_health(u1)
  assert_eq(th.summary.direct_report_count, 2)
  assert_true(th.summary.at_risk_count >= 1)
  assert_true(th.summary.overdue_count >= 1)
  assert_true(th.summary.overload_count >= 1)
  assert_true(th.summary.low_mood_count >= 1)

  let t_body : Map[String, Json] = Map([])
  t_body["name"] = Json::string("我的专属复盘模板")
  t_body["items"] = Json::array([Json::string("议题一"), Json::string("议题二")])
  let custom = store.create_template(t_body, u1)
  assert_eq(store.list_templates_for_user(u1).length(), 5)
  assert_eq(store.list_templates_for_user(u2).length(), 4)
  assert_forbidden(try { let _ = store.update_template(custom.id, t_body, admin); Ok(()) } catch { e => Err(e) })
  assert_forbidden(try { store.delete_template(custom.id, admin); Ok(()) } catch { e => Err(e) })
  assert_forbidden(try { store.delete_template("tpl_weekly_sync", admin); Ok(()) } catch { e => Err(e) })
}

///|
test "search & privacy: cross-session full-text search never leaks other pairs or counterpart private notes" {
  let store = @one_on_one_server.Store::open(":memory:")
  defer store.close()

  let manager = mk_user(601, "林主管")
  let reportee = mk_user(602, "苏成员")
  let outsider = mk_user(603, "外部同事")
  let sys_admin = mk_user(1, "系统管理员", is_admin=true)

  let p_body : Map[String, Json] = Map([])
  p_body["partnerId"] = Json::number(602.0)
  p_body["partnerName"] = Json::string("苏成员")
  p_body["myRole"] = Json::string("manager")
  let pair = store.create_pair(p_body, manager)

  let s_body : Map[String, Json] = Map([])
  s_body["sessionDate"] = Json::string("2026-12-22")
  s_body["title"] = Json::string("分布式架构专项同步")
  let (ses, _) = store.create_session(pair.pair.id, s_body, manager)

  let ag_body : Map[String, Json] = Map([])
  ag_body["title"] = Json::string("网关限流策略升级方案")
  ag_body["notes"] = Json::string("核心网关吞吐指标达标")
  let _ = store.create_agenda_item(ses.id, ag_body, reportee)

  let act_body : Map[String, Json] = Map([])
  act_body["title"] = Json::string("补齐网关压测报告")
  act_body["ownerId"] = Json::number(602.0)
  let _ = store.create_action_item(ses.id, act_body, manager)

  let grw_body : Map[String, Json] = Map([])
  grw_body["title"] = Json::string("主导网关零停机升级")
  grw_body["category"] = Json::string("milestone")
  grw_body["description"] = Json::string("核心网关可用性提升至 99.99%")
  let _ = store.create_growth_record(pair.pair.id, grw_body, manager)

  let _ = store.upsert_my_private_note(
    ses.id,
    "MGR_TOP_SECRET_PROMOTION_GATEWAY_NOTE",
    manager,
  )
  let _ = store.upsert_my_private_note(
    ses.id,
    "MEM_TOP_SECRET_CAREER_GATEWAY_NOTE",
    reportee,
  )

  // Manager finds agenda, action, growth, AND own private note
  let mgr_all = store.search_workspace(manager, "网关", scope_raw="all")
  assert_true(mgr_all.counts.agenda >= 1)
  assert_eq(mgr_all.counts.action, 1)
  assert_eq(mgr_all.counts.growth, 1)
  assert_eq(mgr_all.counts.private_count, 0) // Chinese keyword not in English secret

  let mgr_sec = store.search_workspace(manager, "GATEWAY_NOTE", scope_raw="all")
  assert_eq(mgr_sec.counts.private_count, 1)
  assert_eq(mgr_sec.results.length(), 1)
  assert_true(mgr_sec.results[0].snippet.contains("MGR_TOP_SECRET"))
  assert_true(!mgr_sec.results[0].snippet.contains("MEM_TOP_SECRET"))

  // Manager searching specifically for reportee's secret gets 0 hits
  let mgr_leak = store.search_workspace(
    manager,
    "MEM_TOP_SECRET",
    scope_raw="private",
  )
  assert_eq(mgr_leak.total, 0)

  // Reportee searching for manager's secret gets 0 hits, but finds own secret
  let mem_leak = store.search_workspace(
    reportee,
    "MGR_TOP_SECRET",
    scope_raw="all",
  )
  assert_eq(mem_leak.total, 0)
  let mem_own = store.search_workspace(
    reportee,
    "MEM_TOP_SECRET",
    scope_raw="private",
  )
  assert_eq(mem_own.total, 1)
  assert_eq(mem_own.results[0].is_private, true)

  // Outsider AND System Admin get 0 hits on all scopes
  for intruder in [outsider, sys_admin] {
    assert_eq(store.search_workspace(intruder, "网关", scope_raw="all").total, 0)
    assert_eq(
      store.search_workspace(intruder, "MGR_TOP_SECRET", scope_raw="all").total,
      0,
    )
    assert_eq(
      store.search_workspace(intruder, "MEM_TOP_SECRET", scope_raw="all").total,
      0,
    )
  }
}

///|
test "team health & privacy: direct reports only, risk alerts (>21d, consecutive overload, low mood), admin isolated" {
  let store = @one_on_one_server.Store::open(":memory:")
  defer store.close()

  let mgr_a = mk_user(701, "王主管")
  let mgr_b = mk_user(702, "赵主管")
  let rep_risk = mk_user(703, "张高危")
  let rep_ok = mk_user(704, "刘平稳")
  let sys_admin = mk_user(1, "系统管理员", is_admin=true)

  let now_ms = @plugin_kit.now_ms()
  let d_40 = @one_on_one_server.shift_date_days(now_ms, -40L)
  let d_25 = @one_on_one_server.shift_date_days(now_ms, -25L)
  let d_3 = @one_on_one_server.shift_date_days(now_ms, -3L)

  // Pair 1: mgr_a -> rep_risk (active, last session 25d ago, consecutive heavy->overloaded, mood 3->2, 1 rolled action)
  let p1_b : Map[String, Json] = Map([])
  p1_b["partnerId"] = Json::number(703.0)
  p1_b["partnerName"] = Json::string("张高危")
  p1_b["myRole"] = Json::string("manager")
  let p1 = store.create_pair(p1_b, mgr_a)

  let s1_b : Map[String, Json] = Map([])
  s1_b["sessionDate"] = Json::string(d_40)
  s1_b["status"] = Json::string("completed")
  let (s1, _) = store.create_session(p1.pair.id, s1_b, mgr_a)
  let act_b : Map[String, Json] = Map([])
  act_b["title"] = Json::string("历史积压行动项")
  act_b["ownerId"] = Json::number(703.0)
  let _ = store.create_action_item(s1.id, act_b, mgr_a)
  let pls1 : Map[String, Json] = Map([])
  pls1["moodScore"] = Json::number(3.0)
  pls1["workloadLevel"] = Json::string("heavy")
  let _ = store.upsert_pulse_checkin(s1.id, pls1, rep_risk)

  let s2_b : Map[String, Json] = Map([])
  s2_b["sessionDate"] = Json::string(d_25)
  s2_b["status"] = Json::string("completed")
  let (s2, rolled) = store.create_session(p1.pair.id, s2_b, mgr_a)
  assert_eq(rolled, 1)
  let pls2 : Map[String, Json] = Map([])
  pls2["moodScore"] = Json::number(2.0)
  pls2["workloadLevel"] = Json::string("overloaded")
  let _ = store.upsert_pulse_checkin(s2.id, pls2, rep_risk)
  let _ = store.upsert_my_private_note(s2.id, "REP_PRIVATE_NEVER_IN_HEALTH", rep_risk)

  // Pair 2: mgr_a -> rep_ok (active, healthy, 3 days ago, mood 5, balanced)
  let p2_b : Map[String, Json] = Map([])
  p2_b["partnerId"] = Json::number(704.0)
  p2_b["partnerName"] = Json::string("刘平稳")
  p2_b["myRole"] = Json::string("manager")
  let p2 = store.create_pair(p2_b, mgr_a)
  let s3_b : Map[String, Json] = Map([])
  s3_b["sessionDate"] = Json::string(d_3)
  s3_b["status"] = Json::string("completed")
  let (s3, _) = store.create_session(p2.pair.id, s3_b, mgr_a)
  let pls3 : Map[String, Json] = Map([])
  pls3["moodScore"] = Json::number(5.0)
  pls3["workloadLevel"] = Json::string("balanced")
  let _ = store.upsert_pulse_checkin(s3.id, pls3, rep_ok)

  // Pair 3: mgr_b -> mgr_a (mgr_a is MEMBER here, must NOT appear in mgr_a's team health!)
  let p3_b : Map[String, Json] = Map([])
  p3_b["partnerId"] = Json::number(702.0)
  p3_b["partnerName"] = Json::string("赵主管")
  p3_b["myRole"] = Json::string("member")
  let _ = store.create_pair(p3_b, mgr_a)

  // Pair 4: mgr_b -> rep_b (other manager's team)
  let p4_b : Map[String, Json] = Map([])
  p4_b["partnerId"] = Json::number(705.0)
  p4_b["partnerName"] = Json::string("钱他人下属")
  p4_b["myRole"] = Json::string("manager")
  let _ = store.create_pair(p4_b, mgr_b)

  // mgr_a's team health: strictly 2 direct reports, rep_risk sorted first with all 3 alerts
  let th_a = store.get_team_health(mgr_a)
  assert_eq(th_a.summary.direct_report_count, 2)
  assert_eq(th_a.summary.at_risk_count, 1)
  assert_eq(th_a.summary.overdue_count, 1)
  assert_eq(th_a.summary.overload_count, 1)
  assert_eq(th_a.summary.low_mood_count, 1)
  assert_eq(th_a.members[0].member_id, 703)
  assert_eq(th_a.members[0].overdue_21d, true)
  assert_eq(th_a.members[0].consecutive_overload, true)
  assert_eq(th_a.members[0].low_mood_risk, true)
  assert_eq(th_a.members[0].risk_level, "high")
  assert_eq(th_a.members[0].rolled_action_count, 1)
  assert_eq(th_a.members[1].member_id, 704)
  assert_eq(th_a.members[1].risk_level, "healthy")

  // Verify JSON payload NEVER contains private note text
  assert_true(!th_a.to_json().stringify().contains("REP_PRIVATE_NEVER_IN_HEALTH"))

  // System admin with 0 direct reports gets 0 members (cannot see mgr_a or mgr_b's teams!)
  let th_admin = store.get_team_health(sys_admin)
  assert_eq(th_admin.summary.direct_report_count, 0)
  assert_eq(th_admin.members.length(), 0)

  // rep_risk (not a manager) gets 0 members
  assert_eq(store.get_team_health(rep_risk).members.length(), 0)

  // Admin & outsider get 403 on pair review report & markdown export
  for intruder in [mgr_b, sys_admin] {
    assert_forbidden(try { let _ = store.get_pair_review_report(p1.pair.id, "", "", intruder); Ok(()) } catch { e => Err(e) })
    assert_forbidden(try { let _ = store.export_session_markdown(s2.id, intruder); Ok(()) } catch { e => Err(e) })
    assert_forbidden(try { let _ = store.get_session_checkin_for_user(s2.id, intruder); Ok(()) } catch { e => Err(e) })
  }
}

///|
test "pre-meeting async check-in: custom questions, auto-sync to agenda & summary, idempotent resubmission" {
  let store = @one_on_one_server.Store::open(":memory:")
  defer store.close()

  let manager = mk_user(801, "周主管")
  let reportee = mk_user(802, "吴成员")
  let admin = mk_user(1, "管理员", is_admin=true)

  let p_b : Map[String, Json] = Map([])
  p_b["partnerId"] = Json::number(802.0)
  p_b["partnerName"] = Json::string("吴成员")
  p_b["myRole"] = Json::string("manager")
  let pair = store.create_pair(p_b, manager)

  let s_b : Map[String, Json] = Map([])
  s_b["templateId"] = Json::string("")
  s_b["title"] = Json::string("双周同步")
  let (ses, _) = store.create_session(pair.pair.id, s_b, manager)

  // Member cannot customize manager's questions; admin gets 403
  let q_b : Map[String, Json] = Map([])
  q_b["questions"] = Json::array([
    Json::string("本周核心产出是什么？"),
    Json::string("需要我协调哪些阻塞？"),
    Json::string("下周想重点探讨什么？"),
  ])
  assert_forbidden(try { let _ = store.update_session_checkin_questions(ses.id, q_b, reportee); Ok(()) } catch { e => Err(e) })
  assert_forbidden(try { let _ = store.update_session_checkin_questions(ses.id, q_b, admin); Ok(()) } catch { e => Err(e) })

  let saved_q = store.update_session_checkin_questions(ses.id, q_b, manager)
  assert_eq(saved_q.questions.length(), 3)
  assert_eq(saved_q.questions[0], "本周核心产出是什么？")

  // First submission with 2 non-empty answers and 1 empty answer
  let sub1 : Map[String, Json] = Map([])
  sub1["answers"] = Json::array([
    Json::string("完成了支付对账模块上线"),
    Json::string("测试环境账号审批较慢"),
    Json::string(""),
  ])
  let (chk1, synced1, agendas1, ses1) = store.submit_session_checkin(
    ses.id,
    sub1,
    reportee,
  )
  assert_eq(synced1, 2)
  assert_eq(agendas1.length(), 2)
  assert_eq(agendas1[0].source_key, "checkin:q0")
  assert_eq(agendas1[0].notes, "完成了支付对账模块上线")
  assert_eq(agendas1[1].source_key, "checkin:q1")
  assert_true(chk1.submitted_at != "")
  assert_true(ses1.summary.contains("【会前异步收集"))
  assert_true(ses1.summary.contains("完成了支付对账模块上线"))

  // Resubmission with updated answer 1 and new answer 3 -> MUST be idempotent (no duplicate q0/q1 rows!)
  let sub2 : Map[String, Json] = Map([])
  sub2["answers"] = Json::array([
    Json::string("完成了支付对账模块上线并零故障运行 7 天"),
    Json::string("测试环境账号审批较慢"),
    Json::string("希望聊聊 Q2 晋升答辩准备"),
  ])
  let (_, synced2, agendas2, ses2) = store.submit_session_checkin(
    ses.id,
    sub2,
    reportee,
  )
  assert_eq(synced2, 3)
  assert_eq(agendas2.length(), 3) // Strictly 3 rows, NOT 5!
  assert_eq(agendas2[0].notes, "完成了支付对账模块上线并零故障运行 7 天")
  assert_eq(agendas2[2].source_key, "checkin:q2")
  // Summary contains updated answer and does NOT duplicate the header marker
  assert_true(ses2.summary.contains("零故障运行 7 天"))
  let first_idx = ses2.summary.find("【会前异步收集")
  assert_true(first_idx is Some(_))
  let rest = ses2.summary[first_idx.unwrap() + 7:].to_owned()
  assert_true(rest.find("【会前异步收集") is None)
}

///|
test "review report, single-session markdown export, and action scope filters (exclude private notes)" {
  let store = @one_on_one_server.Store::open(":memory:")
  defer store.close()

  let manager = mk_user(901, "郑主管")
  let reportee = mk_user(902, "冯成员")

  let p_b : Map[String, Json] = Map([])
  p_b["partnerId"] = Json::number(902.0)
  p_b["partnerName"] = Json::string("冯成员")
  p_b["myRole"] = Json::string("manager")
  let pair = store.create_pair(p_b, manager)

  let now_ms = @plugin_kit.now_ms()
  let d_10 = @one_on_one_server.shift_date_days(now_ms, -10L)
  let d_2 = @one_on_one_server.shift_date_days(now_ms, -2L)
  let d_plus_5 = @one_on_one_server.shift_date_days(now_ms, 5L)

  let s_b : Map[String, Json] = Map([])
  s_b["sessionDate"] = Json::string(d_10)
  s_b["title"] = Json::string("季度目标复盘")
  s_b["status"] = Json::string("completed")
  let (ses, _) = store.create_session(pair.pair.id, s_b, manager)
  let sum_patch : Map[String, Json] = Map([])
  sum_patch["summary"] = Json::string("确认了核心指标提升路径与下阶段分工")
  let _ = store.update_session(ses.id, sum_patch, manager)

  // Add 1 done action (manager), 1 open overdue action (member), 1 open future action (manager)
  let a1_b : Map[String, Json] = Map([])
  a1_b["title"] = Json::string("完成年度复盘材料")
  a1_b["ownerId"] = Json::number(901.0)
  let a1 = store.create_action_item(ses.id, a1_b, manager)
  let done_p : Map[String, Json] = Map([])
  done_p["status"] = Json::string("done")
  let _ = store.update_action_item(a1.id, done_p, manager)

  let a2_b : Map[String, Json] = Map([])
  a2_b["title"] = Json::string("逾期未完成事项")
  a2_b["ownerId"] = Json::number(902.0)
  a2_b["dueDate"] = Json::string(d_2)
  let _ = store.create_action_item(ses.id, a2_b, manager)

  let a3_b : Map[String, Json] = Map([])
  a3_b["title"] = Json::string("主管待办事项")
  a3_b["ownerId"] = Json::number(901.0)
  a3_b["dueDate"] = Json::string(d_plus_5)
  let _ = store.create_action_item(ses.id, a3_b, manager)

  // Add private notes on BOTH sides -> MUST NEVER APPEAR in review report or markdown export
  let _ = store.upsert_my_private_note(ses.id, "SECRET_MGR_NOTE_DO_NOT_EXPORT", manager)
  let _ = store.upsert_my_private_note(ses.id, "SECRET_MEM_NOTE_DO_NOT_EXPORT", reportee)

  // Add pulse & growth
  let pls : Map[String, Json] = Map([])
  pls["moodScore"] = Json::number(4.0)
  pls["workloadLevel"] = Json::string("balanced")
  let _ = store.upsert_pulse_checkin(ses.id, pls, reportee)

  let grw : Map[String, Json] = Map([])
  grw["recordDate"] = Json::string(d_10)
  grw["category"] = Json::string("milestone")
  grw["title"] = Json::string("独立完成核心引擎重构")
  grw["description"] = Json::string("吞吐量提升 2 倍")
  let _ = store.create_growth_record(pair.pair.id, grw, manager)

  // 1. Verify annual/stage review report
  let report = store.get_pair_review_report(pair.pair.id, "", "", manager)
  assert_eq(report.session_count, 1)
  assert_eq(report.completed_action_count, 1)
  assert_eq(report.open_action_count, 2)
  assert_eq(report.total_action_count, 3)
  assert_eq(report.growth_records.length(), 1)
  assert_true(report.markdown.contains("独立完成核心引擎重构"))
  assert_true(report.markdown.contains("确认了核心指标提升路径"))
  assert_true(!report.markdown.contains("SECRET_MGR_NOTE_DO_NOT_EXPORT"))
  assert_true(!report.markdown.contains("SECRET_MEM_NOTE_DO_NOT_EXPORT"))
  assert_true(!report.markdown.to_lower().contains("dootask"))

  // 2. Verify single-session Markdown export excludes private notes
  let md = store.export_session_markdown(ses.id, manager)
  assert_true(md.contains("季度目标复盘"))
  assert_true(md.contains("逾期未完成事项"))
  assert_true(!md.contains("SECRET_MGR_NOTE_DO_NOT_EXPORT"))
  assert_true(!md.contains("SECRET_MEM_NOTE_DO_NOT_EXPORT"))
  assert_true(!md.to_lower().contains("dootask"))

  // 3. Verify enhanced global action scope filters (mine, partner, overdue)
  let counts = store.get_my_action_counts(manager, status_filter="open")
  assert_eq(counts.all, 2)
  assert_eq(counts.mine, 1)
  assert_eq(counts.partner, 1)
  assert_eq(counts.overdue, 1)
  let partner_only = store.list_my_actions(
    manager,
    status_filter="open",
    scope_filter="partner",
  )
  assert_eq(partner_only.length(), 1)
  assert_eq(partner_only[0].item.title, "逾期未完成事项")
  let overdue_only = store.list_my_actions(
    manager,
    status_filter="open",
    scope_filter="overdue",
  )
  assert_eq(overdue_only.length(), 1)
  assert_eq(overdue_only[0].item.title, "逾期未完成事项")
}

///|
test "migration: smooth upgrade from legacy v0.1.0 SQLite DB preserves all data and backfills v2 tables idempotently" {
  let conn = @sqlite3.Connection::open(":memory:") catch {
    e => fail("Open legacy db failed: \{@debug.to_string(e)}")
  }
  // Create exact legacy v0.1.0 schema WITHOUT session_checkins, user_upgrade_markers,
  // sessions.checkin_summary, or agenda_items.source_key
  let legacy_sql =
    #|CREATE TABLE user_seed_markers (userid INTEGER PRIMARY KEY, seeded_at TEXT NOT NULL);
    #|CREATE TABLE pairs (
    #|  id TEXT PRIMARY KEY, manager_id INTEGER NOT NULL, manager_name TEXT NOT NULL DEFAULT '',
    #|  member_id INTEGER NOT NULL, member_name TEXT NOT NULL DEFAULT '',
    #|  cadence TEXT NOT NULL DEFAULT 'weekly', preferred_weekday INTEGER NOT NULL DEFAULT 3,
    #|  preferred_time TEXT NOT NULL DEFAULT '15:00', default_template_id TEXT NOT NULL DEFAULT 'tpl_weekly_sync',
    #|  status TEXT NOT NULL DEFAULT 'active', next_session_date TEXT NOT NULL DEFAULT '',
    #|  notes TEXT NOT NULL DEFAULT '', created_by INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE sessions (
    #|  id TEXT PRIMARY KEY, pair_id TEXT NOT NULL, session_date TEXT NOT NULL, title TEXT NOT NULL,
    #|  status TEXT NOT NULL DEFAULT 'in_progress', template_id TEXT NOT NULL DEFAULT '',
    #|  summary TEXT NOT NULL DEFAULT '', reminded_at TEXT NOT NULL DEFAULT '',
    #|  completed_at TEXT NOT NULL DEFAULT '', created_by INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE agenda_items (
    #|  id TEXT PRIMARY KEY, session_id TEXT NOT NULL, pair_id TEXT NOT NULL, title TEXT NOT NULL,
    #|  notes TEXT NOT NULL DEFAULT '', discussed INTEGER NOT NULL DEFAULT 0, author_id INTEGER NOT NULL,
    #|  author_name TEXT NOT NULL DEFAULT '', author_role TEXT NOT NULL DEFAULT 'member',
    #|  sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    #|);
    #|INSERT INTO user_seed_markers (userid, seeded_at) VALUES (999, '2026-12-01T00:00:00Z');
    #|INSERT INTO pairs (id, manager_id, manager_name, member_id, member_name, cadence, preferred_weekday, preferred_time, default_template_id, status, next_session_date, notes, created_by, created_at, updated_at)
    #|  VALUES ('legacy_pair_1', 999, '老用户主管', 900101, '老下属', 'weekly', 3, '15:00', 'tpl_weekly_sync', 'active', '2027-01-05', '老数据保留校验', 999, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');
    #|INSERT INTO sessions (id, pair_id, session_date, title, status, template_id, summary, reminded_at, completed_at, created_by, created_at, updated_at)
    #|  VALUES ('legacy_ses_1', 'legacy_pair_1', '2026-12-28', '历史谈话场次', 'in_progress', '', '历史摘要完好保留', '', '', 999, '2026-12-28T00:00:00Z', '2026-12-28T00:00:00Z');
    #|INSERT INTO agenda_items (id, session_id, pair_id, title, notes, discussed, author_id, author_name, author_role, sort_order, created_at, updated_at)
    #|  VALUES ('legacy_agd_1', 'legacy_ses_1', 'legacy_pair_1', '历史议题完好保留', '讨论记录', 1, 999, '老用户主管', 'manager', 0, '2026-12-28T00:00:00Z', '2026-12-28T00:00:00Z');
  let mut rem : StringView = legacy_sql[:]
  while true {
    match (conn.prepare_next(rem) catch { _ => break }) {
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
  // Re-open same legacy DB connection with upgraded Store::open_with_conn -> must idempotently migrate columns & tables
  let store = @one_on_one_server.Store::open_with_conn(conn)
  defer store.close()
  let legacy_user = mk_user(999, "老用户主管")
  store.ensure_user_seeded(legacy_user, false)
  // Run a second time to verify idempotency
  store.ensure_user_seeded(legacy_user, false)

  // Verify legacy pair & session & agenda survived untouched
  let legacy_pair = store.get_pair_for_user("legacy_pair_1", legacy_user)
  assert_eq(legacy_pair.notes, "老数据保留校验")
  let (_, legacy_ses, legacy_agendas, _, _, _) = store.get_session_detail_payload(
    "legacy_ses_1",
    legacy_user,
  )
  assert_true(legacy_ses.summary.contains("历史摘要完好保留"))
  let mut has_legacy_agenda = false
  for ag in legacy_agendas {
    if ag.id == "legacy_agd_1" {
      has_legacy_agenda = true
    }
  }
  assert_true(has_legacy_agenda)

  // Verify v2 upgrade backfill created check-in on legacy_ses_1 AND 1 at-risk direct report sample
  let chk = store.get_session_checkin_for_user("legacy_ses_1", legacy_user)
  assert_true(chk.submitted_at != "")
  let th = store.get_team_health(legacy_user)
  assert_eq(th.summary.direct_report_count, 2)
  assert_true(th.summary.at_risk_count >= 1)
}
